use chrono::{Datelike, Local, NaiveDate, NaiveDateTime, Weekday};
use serde::{Deserialize, Serialize};

use crate::ai::adapter::{ChatMessage, ChatRequest};
use crate::ai::breakdown::strip_code_fences;
use crate::ai::error::{AiError, AiErrorCode};

/// 输入与输出业务校验上限。
pub const MAX_TEXT_CHARS: usize = 16_000;
pub const MAX_USER_NOTE_CHARS: usize = 200;
pub const MAX_DOCS: usize = 5;
pub const MAX_DOC_NAME_CHARS: usize = 160;
pub const MAX_IMAGES: usize = 4;
pub const MAX_IMAGE_DATA_URL_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_TOTAL_IMAGES_BYTES: usize = 6 * 1024 * 1024;

pub const MAX_ROOT_TASKS: usize = 15;
pub const MAX_SUBTASKS_PER_TASK: usize = 10;
pub const MAX_TOTAL_TASKS: usize = 50;
pub const MAX_ASSUMPTIONS: usize = 10;
pub const MAX_TITLE_CHARS: usize = 120;
pub const MAX_DESCRIPTION_CHARS: usize = 2000;
pub const MAX_ASSUMPTION_CHARS: usize = 200;

/// 附加文档输入(Markdown / 纯文本)。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntakeDocumentInput {
    pub name: String,
    pub content: String,
}

/// 附加图片输入(仅接受前端编码好的安全 data URL)。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntakeImageInput {
    pub name: String,
    pub data_url: String,
}

/// 分析整理上下文:仅包含用户输入、文档、图片与本地日期(不含已有任务、标签或数据库主键)。
#[derive(Debug, Clone)]
pub struct IntakeContext {
    pub raw_text: String,
    pub documents: Vec<IntakeDocumentInput>,
    pub images: Vec<IntakeImageInput>,
    pub user_note: String,
    pub today_local: String,
    pub weekday_cn: String,
    /// 清洗文档/文本中内嵌 base64 图片时记录的剥离数量。
    pub stripped_inline_images: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IntakeSubtaskItem {
    pub title: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub due_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IntakeTaskItem {
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub priority: i32,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub tag_ids: Vec<String>,
    #[serde(default)]
    pub subtasks: Vec<IntakeSubtaskItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IntakeOutput {
    pub assumptions: Vec<String>,
    pub tasks: Vec<IntakeTaskItem>,
}

/// 内存候选缓存(退出即弃)。
#[derive(Debug, Clone)]
pub struct StoredIntakeProposal {
    pub proposal_id: String,
    pub model_snapshot: String,
    pub created_at: String,
    pub output: IntakeOutput,
}

/// 返回本地当前日期(YYYY-MM-DD)与中文星期几。
pub fn today_local_with_weekday() -> (String, String) {
    let now = Local::now().date_naive();
    let weekday = match now.weekday() {
        Weekday::Mon => "周一",
        Weekday::Tue => "周二",
        Weekday::Wed => "周三",
        Weekday::Thu => "周四",
        Weekday::Fri => "周五",
        Weekday::Sat => "周六",
        Weekday::Sun => "周日",
    };
    (now.format("%Y-%m-%d").to_string(), weekday.to_string())
}

/// 清洗 Markdown / HTML 中内嵌的 base64 图片 data URL,避免单张内联图片撑爆模型上下文。
pub fn sanitize_markdown_embedded_images(text: &str) -> (String, usize) {
    let stripped_bom = text.trim_start_matches('\u{feff}');
    let mut out = String::with_capacity(stripped_bom.len());
    let mut rest = stripped_bom;
    let mut count = 0usize;

    while let Some(pos) = rest.find("data:image/") {
        out.push_str(&rest[..pos]);
        let after = &rest[pos..];
        // 找到 data URI 结束边界(Markdown `)`、HTML引号、空白或换行)
        let end = after
            .find(|c: char| matches!(c, ')' | '"' | '\'' | '>' | ' ' | '\t' | '\r' | '\n'))
            .unwrap_or(after.len());
        let token = &after[..end];
        if token.contains(";base64,") {
            out.push_str("[内嵌图片已省略]");
            count += 1;
        } else {
            out.push_str(token);
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    (out, count)
}

fn validate_image_data_url(data_url: &str) -> Result<(), AiError> {
    let allowed = [
        "data:image/png;base64,",
        "data:image/jpeg;base64,",
        "data:image/webp;base64,",
    ];
    let Some(prefix) = allowed.iter().find(|p| data_url.starts_with(*p)) else {
        return Err(AiError::new(
            AiErrorCode::Validation,
            "仅支持 PNG、JPEG、WebP 格式的本地图片",
        ));
    };
    let payload = &data_url[prefix.len()..];
    if payload.trim().is_empty() {
        return Err(AiError::new(AiErrorCode::Validation, "图片内容为空"));
    }
    if data_url.len() > MAX_IMAGE_DATA_URL_BYTES {
        return Err(AiError::new(
            AiErrorCode::Validation,
            "单张图片过大(上限 2MB),请压缩后重试",
        ));
    }
    Ok(())
}

/// 校验并构造整理上下文。
pub fn prepare_context(
    raw_text: &str,
    documents: Vec<IntakeDocumentInput>,
    images: Vec<IntakeImageInput>,
    user_note: &str,
    today_local: String,
    weekday_cn: String,
) -> Result<IntakeContext, AiError> {
    let user_note = user_note.trim().to_string();
    if user_note.chars().count() > MAX_USER_NOTE_CHARS {
        return Err(AiError::new(
            AiErrorCode::Validation,
            format!("补充要求过长(最多 {} 字)", MAX_USER_NOTE_CHARS),
        ));
    }
    if documents.len() > MAX_DOCS {
        return Err(AiError::new(
            AiErrorCode::Validation,
            format!("单次最多附加 {} 个文档", MAX_DOCS),
        ));
    }
    if images.len() > MAX_IMAGES {
        return Err(AiError::new(
            AiErrorCode::Validation,
            format!("单次最多附加 {} 张图片", MAX_IMAGES),
        ));
    }

    let mut stripped_inline_images = 0usize;
    let (clean_raw, n0) = sanitize_markdown_embedded_images(raw_text);
    stripped_inline_images += n0;
    let clean_raw = clean_raw.trim().to_string();

    let mut clean_docs = Vec::with_capacity(documents.len());
    for doc in documents {
        let name = doc.name.trim();
        let safe_name = if name.is_empty() {
            "未命名文档.md".to_string()
        } else {
            name.chars().take(MAX_DOC_NAME_CHARS).collect()
        };
        let (clean_content, n) = sanitize_markdown_embedded_images(&doc.content);
        stripped_inline_images += n;
        let clean_content = clean_content.trim().to_string();
        if !clean_content.is_empty() {
            clean_docs.push(IntakeDocumentInput {
                name: safe_name,
                content: clean_content,
            });
        }
    }

    let mut total_image_bytes = 0usize;
    let mut clean_images = Vec::with_capacity(images.len());
    for img in images {
        let url = img.data_url.trim().to_string();
        validate_image_data_url(&url)?;
        total_image_bytes += url.len();
        if total_image_bytes > MAX_TOTAL_IMAGES_BYTES {
            return Err(AiError::new(
                AiErrorCode::Validation,
                "附加图片总大小超出上限(6MB),请减少图片数量",
            ));
        }
        let name = img.name.trim();
        clean_images.push(IntakeImageInput {
            name: if name.is_empty() {
                "图片".to_string()
            } else {
                name.chars().take(MAX_DOC_NAME_CHARS).collect()
            },
            data_url: url,
        });
    }

    let total_text_chars: usize = clean_raw.chars().count()
        + clean_docs.iter().map(|d| d.content.chars().count()).sum::<usize>();
    if total_text_chars == 0 && clean_images.is_empty() {
        return Err(AiError::new(
            AiErrorCode::Validation,
            "请输入待整理内容,或导入 Markdown 文档 / 图片",
        ));
    }
    if total_text_chars > MAX_TEXT_CHARS {
        return Err(AiError::new(
            AiErrorCode::Validation,
            format!(
                "文本与文档总字数超出上限({} / {} 字),请精简或分批整理",
                total_text_chars, MAX_TEXT_CHARS
            ),
        ));
    }

    Ok(IntakeContext {
        raw_text: clean_raw,
        documents: clean_docs,
        images: clean_images,
        user_note,
        today_local,
        weekday_cn,
        stripped_inline_images,
    })
}

const SYSTEM_PROMPT: &str = "你是任务收集、分析整理与拆解助手。根据用户提供的自由文本、Markdown 文档与/或图片，提炼并整理为可直接执行的待办任务结构。\
只输出一个 JSON 对象，不要输出任何其他文字、解释或代码块标记。格式：\
{\"assumptions\":[\"需要用户确认的假设\"],\"tasks\":[{\"title\":\"主任务标题\",\"description\":\"背景补充或执行说明\",\"priority\":0,\"due_date\":null,\"subtasks\":[{\"title\":\"子任务标题\",\"instructions\":\"具体执行说明\",\"due_date\":null}]}]}\
要求：\
- 严格遵守两级层级（主任务 tasks + 子任务 subtasks），禁止再嵌套第三层。\
- 只提取可执行的行动项，过滤寒暄、纯背景陈述；若输入为 Markdown，遇到 `- [x]`、删除线或明确已完成的内容仅作背景参考，不要创建为新待办；参考标题与列表结构合理归纳为主任务和子任务。\
- 若附带图片（如聊天截图、白板、清单、日程、原型图），请先提取图中待办与时间节点，再与文本/文档信息合并去重；若图片局部模糊导致信息不确定，请在 assumptions 中写明。\
- 简单独立的事项直接作为主任务且 subtasks 为空数组 []，不要强行拆子任务；复杂复合目标拆出 2 到 7 个可直接开始执行的子任务。\
- title、description、instructions 均为纯文本，不使用 Markdown 符号或 HTML。\
- priority 为整数：0=无、1=低、2=中、3=高、4=紧急；原文未体现紧迫程度时填 0。\
- due_date 为 null、\"YYYY-MM-DD\" 或 \"YYYY-MM-DD HH:mm\"；结合给定本地日期把相对时间（如明天、下周五）换算为具体日期，未提及时间时必须为 null，严禁编造日期。\
- 不要输出任何标签字段（标签由用户在界面统一指定）。\
- 主任务最多 15 项，每项最多 10 个子任务，总任务数不超过 50 项。";

fn build_user_message(ctx: &IntakeContext) -> String {
    let mut msg = String::new();
    msg.push_str(&format!(
        "当前本地日期：{}（{}）\n",
        ctx.today_local, ctx.weekday_cn
    ));
    if !ctx.user_note.is_empty() {
        msg.push_str("补充要求：");
        msg.push_str(&ctx.user_note);
        msg.push('\n');
    }
    if !ctx.raw_text.is_empty() {
        msg.push_str("\n用户输入文本：\n");
        msg.push_str(&ctx.raw_text);
        msg.push('\n');
    }
    for doc in &ctx.documents {
        msg.push_str(&format!("\n--- 文档：{} ---\n", doc.name));
        msg.push_str(&doc.content);
        msg.push('\n');
    }
    if !ctx.images.is_empty() {
        let names: Vec<&str> = ctx.images.iter().map(|i| i.name.as_str()).collect();
        msg.push_str(&format!(
            "\n共附带 {} 张图片（{}），请结合图片中的信息一并分析整理。\n",
            ctx.images.len(),
            names.join("、")
        ));
    }
    msg
}

pub fn build_intake_request(model_id: &str, ctx: &IntakeContext, stream: bool) -> ChatRequest {
    let user_text = build_user_message(ctx);
    let user_msg = if ctx.images.is_empty() {
        ChatMessage::user(user_text)
    } else {
        let urls = ctx.images.iter().map(|i| i.data_url.clone()).collect();
        ChatMessage::user_with_images(user_text, urls)
    };
    let mut req = ChatRequest::new(model_id, vec![ChatMessage::system(SYSTEM_PROMPT), user_msg]);
    req.stream = stream;
    req.json_mode = true;
    req
}

/// 校验并规范化截止日期字符串(仅接受 YYYY-MM-DD 或 YYYY-MM-DD HH:mm)。
pub fn normalize_due_date(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    if s.len() == 10 {
        if let Ok(d) = NaiveDate::parse_from_str(s, "%Y-%m-%d") {
            return Some(d.format("%Y-%m-%d").to_string());
        }
        return None;
    }
    // 兼容 ISO "YYYY-MM-DDTHH:MM" 或带秒 "YYYY-MM-DD HH:MM:SS"
    let normalized = s.replace('T', " ");
    let prefix = if normalized.len() >= 16 {
        &normalized[..16]
    } else {
        &normalized
    };
    if let Ok(dt) = NaiveDateTime::parse_from_str(prefix, "%Y-%m-%d %H:%M") {
        // 如果后缀是 :00 以外的无意义乱码则拒绝
        let tail = normalized[prefix.len()..].trim();
        if tail.is_empty() || (tail.len() == 3 && tail.starts_with(':') && tail[1..].chars().all(|c| c.is_ascii_digit())) {
            return Some(dt.format("%Y-%m-%d %H:%M").to_string());
        }
    }
    None
}

#[derive(Debug, Deserialize)]
struct RawIntakeSubtask {
    title: String,
    #[serde(default)]
    instructions: String,
    #[serde(default)]
    due_date: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawIntakeTask {
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    priority: i32,
    #[serde(default)]
    due_date: Option<String>,
    #[serde(default)]
    subtasks: Vec<RawIntakeSubtask>,
}

#[derive(Debug, Deserialize)]
struct RawIntakeOutput {
    #[serde(default)]
    assumptions: Vec<String>,
    #[serde(default)]
    tasks: Vec<RawIntakeTask>,
}

/// 解析模型输出并完成本地强校验(标签不交由 AI 猜测,tag_ids 恒为空,由前端统一归属标签或用户微调决定)。
pub fn parse_and_validate(raw: &str) -> Result<IntakeOutput, AiError> {
    let cleaned = strip_code_fences(raw);
    let start = cleaned.find('{');
    let end = cleaned.rfind('}');
    let json_str = match (start, end) {
        (Some(s), Some(e)) if e > s => &cleaned[s..=e],
        _ => {
            return Err(AiError::new(
                AiErrorCode::InvalidFormat,
                "返回内容不是有效的任务整理结构",
            ))
        }
    };
    let parsed: RawIntakeOutput = serde_json::from_str(json_str).map_err(|_| {
        AiError::new(
            AiErrorCode::InvalidFormat,
            "返回内容不是有效的任务整理结构(可能被截断)",
        )
    })?;

    if parsed.tasks.is_empty() {
        return Err(AiError::new(
            AiErrorCode::InvalidFormat,
            "整理结果没有提取出任何可执行任务",
        ));
    }
    if parsed.tasks.len() > MAX_ROOT_TASKS {
        return Err(AiError::new(
            AiErrorCode::InvalidFormat,
            format!("整理结果超过 {} 个主任务上限", MAX_ROOT_TASKS),
        ));
    }

    let mut assumptions: Vec<String> = Vec::new();
    for a in parsed.assumptions {
        let t = a.trim();
        if t.is_empty() {
            continue;
        }
        if assumptions.len() < MAX_ASSUMPTIONS {
            assumptions.push(t.chars().take(MAX_ASSUMPTION_CHARS).collect());
        }
    }

    let mut total_count = 0usize;
    let mut tasks = Vec::with_capacity(parsed.tasks.len());

    for raw_task in parsed.tasks {
        let title = raw_task.title.trim();
        if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
            return Err(AiError::new(
                AiErrorCode::InvalidFormat,
                "存在主任务标题为空或过长",
            ));
        }
        let description = raw_task.description.trim();
        if description.chars().count() > MAX_DESCRIPTION_CHARS {
            return Err(AiError::new(AiErrorCode::InvalidFormat, "主任务描述过长"));
        }
        if raw_task.subtasks.len() > MAX_SUBTASKS_PER_TASK {
            return Err(AiError::new(
                AiErrorCode::InvalidFormat,
                format!("单个主任务的子任务数超过 {} 项上限", MAX_SUBTASKS_PER_TASK),
            ));
        }
        total_count += 1 + raw_task.subtasks.len();
        if total_count > MAX_TOTAL_TASKS {
            return Err(AiError::new(
                AiErrorCode::InvalidFormat,
                format!("整理结果总任务数超过 {} 项上限", MAX_TOTAL_TASKS),
            ));
        }

        let due_date = match raw_task.due_date.as_deref().map(str::trim) {
            None | Some("") => None,
            Some(s) => match normalize_due_date(s) {
                Some(valid) => Some(valid),
                None => {
                    if assumptions.len() < MAX_ASSUMPTIONS {
                        assumptions.push(format!("已忽略无法解析的日期「{}」，请按需手动设置", s));
                    }
                    None
                }
            },
        };

        let mut subtasks = Vec::with_capacity(raw_task.subtasks.len());
        for raw_sub in raw_task.subtasks {
            let sub_title = raw_sub.title.trim();
            if sub_title.is_empty() || sub_title.chars().count() > MAX_TITLE_CHARS {
                return Err(AiError::new(
                    AiErrorCode::InvalidFormat,
                    "存在子任务标题为空或过长",
                ));
            }
            let instructions = raw_sub.instructions.trim();
            if instructions.chars().count() > MAX_DESCRIPTION_CHARS {
                return Err(AiError::new(AiErrorCode::InvalidFormat, "子任务执行说明过长"));
            }
            let sub_due = match raw_sub.due_date.as_deref().map(str::trim) {
                None | Some("") => None,
                Some(s) => normalize_due_date(s),
            };
            subtasks.push(IntakeSubtaskItem {
                title: sub_title.to_string(),
                instructions: instructions.to_string(),
                due_date: sub_due,
            });
        }

        tasks.push(IntakeTaskItem {
            title: title.to_string(),
            description: description.to_string(),
            priority: raw_task.priority.clamp(0, 4),
            due_date,
            tag_ids: Vec::new(),
            subtasks,
        });
    }

    Ok(IntakeOutput { assumptions, tasks })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_embedded_base64_images_in_markdown() {
        let md = "\u{feff}# 会议纪要\n![截图](data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==)\n- [ ] 周五前发版";
        let (clean, count) = sanitize_markdown_embedded_images(md);
        assert_eq!(count, 1);
        assert!(!clean.starts_with('\u{feff}'));
        assert!(!clean.contains("iVBORw0KGgo"));
        assert!(clean.contains("[内嵌图片已省略]"));
        assert!(clean.contains("周五前发版"));
    }

    #[test]
    fn prepare_context_validates_empty_and_images() {
        let err = prepare_context("", vec![], vec![], "", "2026-12-21".into(), "周一".into()).unwrap_err();
        assert_eq!(err.code, AiErrorCode::Validation);

        // 拒绝非 data URL(防 SSRF)
        let bad_img = IntakeImageInput {
            name: "a.png".into(),
            data_url: "https://example.com/a.png".into(),
        };
        let err = prepare_context("", vec![], vec![bad_img], "", "2026-12-21".into(), "周一".into()).unwrap_err();
        assert_eq!(err.code, AiErrorCode::Validation);

        // 纯图片输入合法且不发送标签清单
        let ok_img = IntakeImageInput {
            name: "shot.png".into(),
            data_url: "data:image/png;base64,AAAA".into(),
        };
        let ctx = prepare_context("", vec![], vec![ok_img], "", "2026-12-21".into(), "周一".into()).unwrap();
        let req = build_intake_request("gpt-4o", &ctx, true);
        assert!(req.has_images());
        assert!(req.json_mode);
        assert!(req.messages[1].content.contains("2026-12-21（周一）"));
        assert!(!req.messages[1].content.contains("已有标签清单"));
    }

    #[test]
    fn normalize_due_date_accepts_valid_and_rejects_invalid() {
        assert_eq!(normalize_due_date("2026-12-25").as_deref(), Some("2026-12-25"));
        assert_eq!(normalize_due_date("2026-12-25 14:30").as_deref(), Some("2026-12-25 14:30"));
        assert_eq!(normalize_due_date("2026-12-25T14:30:00").as_deref(), Some("2026-12-25 14:30"));
        assert_eq!(normalize_due_date("2026-02-30"), None);
        assert_eq!(normalize_due_date("下周五"), None);
    }

    #[test]
    fn parse_and_validate_clamps_priority_handles_bad_date_and_leaves_tags_empty() {
        let raw = r##"```json
        {
          "assumptions": ["假定在工作时间完成"],
          "tasks": [
            {
              "title": "发布 v1.0",
              "description": "完成上线清单",
              "priority": 9,
              "due_date": "2026-12-25 18:00",
              "tag_names": ["#工作", "life"],
              "subtasks": [
                {"title": "跑回归测试", "instructions": "执行 npm test", "due_date": "2026-12-24"}
              ]
            },
            {
              "title": "买牛奶",
              "due_date": "明天",
              "subtasks": []
            }
          ]
        }
        ```"##;
        let out = parse_and_validate(raw).unwrap();
        assert_eq!(out.tasks.len(), 2);
        assert_eq!(out.tasks[0].priority, 4);
        assert_eq!(out.tasks[0].due_date.as_deref(), Some("2026-12-25 18:00"));
        assert!(out.tasks[0].tag_ids.is_empty());
        assert_eq!(out.tasks[0].subtasks.len(), 1);
        assert_eq!(out.tasks[1].due_date, None);
        assert!(out.assumptions.iter().any(|a| a.contains("明天")));
    }

    #[test]
    fn parse_and_validate_rejects_empty_and_over_limit() {
        assert!(parse_and_validate(r#"{"assumptions":[],"tasks":[]}"#).is_err());
        assert!(parse_and_validate(r#"{"tasks":[{"title":"   "}]}"#).is_err());
        let too_many: Vec<String> = (0..16)
            .map(|i| format!(r#"{{"title":"t{}"}}"#, i))
            .collect();
        let raw = format!(r#"{{"tasks":[{}]}}"#, too_many.join(","));
        assert!(parse_and_validate(&raw).is_err());
    }
}
