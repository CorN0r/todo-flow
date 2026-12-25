use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::ai::error::{AiError, AiErrorCode};
use crate::ai::intake::{
    normalize_due_date, IntakeTaskItem, StoredIntakeProposal, MAX_DESCRIPTION_CHARS,
    MAX_ROOT_TASKS, MAX_SUBTASKS_PER_TASK, MAX_TITLE_CHARS, MAX_TOTAL_TASKS,
};
use crate::db::task_repo;
use crate::models::task::CreateTaskRequest;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyIntakeResult {
    pub created_root_ids: Vec<String>,
    pub created_subtask_ids: Vec<String>,
    /// true = 重复提交命中幂等回执,直接返回原结果,未重复创建。
    pub already_applied: bool,
}

#[derive(Serialize, Deserialize)]
struct ReceiptPayload {
    created_root_ids: Vec<String>,
    created_subtask_ids: Vec<String>,
}

/// 用户提交内容的规范化指纹(幂等比对:同一 operation_id 相同内容 → 原结果;不同内容 → 冲突)。
pub fn content_hash(tasks: &[IntakeTaskItem]) -> String {
    let mut hasher = Sha256::new();
    for task in tasks {
        hasher.update(task.title.trim().as_bytes());
        hasher.update(b"\x01");
        hasher.update(task.description.trim().as_bytes());
        hasher.update(b"\x01");
        hasher.update(task.priority.to_string().as_bytes());
        hasher.update(b"\x01");
        if let Some(ref d) = task.due_date {
            hasher.update(d.trim().as_bytes());
        }
        hasher.update(b"\x01");
        for tid in &task.tag_ids {
            hasher.update(tid.trim().as_bytes());
            hasher.update(b",");
        }
        hasher.update(b"\x02");
        for sub in &task.subtasks {
            hasher.update(sub.title.trim().as_bytes());
            hasher.update(b"\x01");
            hasher.update(sub.instructions.trim().as_bytes());
            hasher.update(b"\x01");
            if let Some(ref d) = sub.due_date {
                hasher.update(d.trim().as_bytes());
            }
            hasher.update(b"\x03");
        }
        hasher.update(b"\x04");
    }
    format!("{:x}", hasher.finalize())
}

fn validate_tasks(tasks: &[IntakeTaskItem]) -> Result<(), AiError> {
    if tasks.is_empty() {
        return Err(AiError::new(
            AiErrorCode::Validation,
            "没有选中任何要创建的任务",
        ));
    }
    if tasks.len() > MAX_ROOT_TASKS {
        return Err(AiError::new(
            AiErrorCode::Validation,
            format!("单次最多创建 {} 个主任务", MAX_ROOT_TASKS),
        ));
    }
    let mut total = 0usize;
    for task in tasks {
        let title = task.title.trim();
        if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
            return Err(AiError::new(
                AiErrorCode::Validation,
                "存在标题为空或过长的主任务",
            ));
        }
        if task.description.chars().count() > MAX_DESCRIPTION_CHARS {
            return Err(AiError::new(
                AiErrorCode::Validation,
                "存在描述过长的主任务",
            ));
        }
        if !(0..=4).contains(&task.priority) {
            return Err(AiError::new(AiErrorCode::Validation, "优先级取值不合法"));
        }
        if let Some(ref due) = task.due_date {
            if !due.trim().is_empty() && normalize_due_date(due).is_none() {
                return Err(AiError::new(AiErrorCode::Validation, "主任务截止日期格式不合法"));
            }
        }
        if task.subtasks.len() > MAX_SUBTASKS_PER_TASK {
            return Err(AiError::new(
                AiErrorCode::Validation,
                format!("单个主任务最多包含 {} 个子任务", MAX_SUBTASKS_PER_TASK),
            ));
        }
        total += 1 + task.subtasks.len();
        if total > MAX_TOTAL_TASKS {
            return Err(AiError::new(
                AiErrorCode::Validation,
                format!("单次最多创建 {} 条任务(含子任务)", MAX_TOTAL_TASKS),
            ));
        }
        for sub in &task.subtasks {
            let sub_title = sub.title.trim();
            if sub_title.is_empty() || sub_title.chars().count() > MAX_TITLE_CHARS {
                return Err(AiError::new(
                    AiErrorCode::Validation,
                    "存在标题为空或过长的子任务",
                ));
            }
            if sub.instructions.chars().count() > MAX_DESCRIPTION_CHARS {
                return Err(AiError::new(
                    AiErrorCode::Validation,
                    "存在执行说明过长的子任务",
                ));
            }
            if let Some(ref due) = sub.due_date {
                if !due.trim().is_empty() && normalize_due_date(due).is_none() {
                    return Err(AiError::new(AiErrorCode::Validation, "子任务截止日期格式不合法"));
                }
            }
        }
    }
    Ok(())
}

/// 单事务批量采纳:创建主任务与子任务,来源统一标记为 `agent`,并记录幂等回执。
pub fn apply_intake_tasks(
    conn: &Connection,
    proposal: &StoredIntakeProposal,
    operation_id: &str,
    tasks: &[IntakeTaskItem],
) -> Result<ApplyIntakeResult, AiError> {
    validate_tasks(tasks)?;
    let submitted_hash = content_hash(tasks);

    let tx = conn
        .unchecked_transaction()
        .map_err(|e| AiError::new(AiErrorCode::Internal, format!("开启事务失败: {}", e)))?;

    // ① 幂等:同一 operation_id 重复提交相同内容 → 原结果;不同内容 → 冲突
    let existing: Option<(String, String)> = tx
        .query_row(
            "SELECT content_hash, result FROM ai_intake_apply_receipts WHERE operation_id = ?1",
            params![operation_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    if let Some((stored_hash, result_json)) = existing {
        if stored_hash == submitted_hash {
            let payload = serde_json::from_str::<ReceiptPayload>(&result_json).unwrap_or(
                ReceiptPayload {
                    created_root_ids: Vec::new(),
                    created_subtask_ids: Vec::new(),
                },
            );
            return Ok(ApplyIntakeResult {
                created_root_ids: payload.created_root_ids,
                created_subtask_ids: payload.created_subtask_ids,
                already_applied: true,
            });
        }
        return Err(AiError::new(
            AiErrorCode::ApplyConflict,
            "该操作已用其他内容提交过,不能重复使用同一操作标识",
        ));
    }

    // ② 同一建议批次只允许采纳一次
    let adopted: Option<String> = tx
        .query_row(
            "SELECT operation_id FROM ai_intake_apply_receipts WHERE proposal_id = ?1",
            params![proposal.proposal_id],
            |row| row.get(0),
        )
        .optional()?;
    if adopted.is_some() {
        return Err(AiError::new(
            AiErrorCode::ApplyConflict,
            "该整理结果已采纳过,如需再次创建请重新生成",
        ));
    }

    // ③ 查询现存有效标签集合(若预览期间某标签被删除,安全忽略不阻断整批事务)
    let valid_tag_ids: HashSet<String> = {
        let mut stmt = tx.prepare("SELECT id FROM tags WHERE deleted_at IS NULL")?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<HashSet<_>, _>>()?;
        rows
    };

    let mut created_root_ids = Vec::with_capacity(tasks.len());
    let mut created_subtask_ids = Vec::new();

    for item in tasks {
        let tag_ids: Vec<String> = item
            .tag_ids
            .iter()
            .filter(|id| valid_tag_ids.contains(id.as_str()))
            .cloned()
            .collect();
        let due_date = item
            .due_date
            .as_deref()
            .and_then(normalize_due_date);

        let root = task_repo::create(
            &tx,
            CreateTaskRequest {
                title: item.title.trim().to_string(),
                description: Some(item.description.trim().to_string()),
                tag_ids: if tag_ids.is_empty() { None } else { Some(tag_ids) },
                parent_task_id: None,
                due_date,
                priority: Some(item.priority),
                reminder: None,
                recurrence: None,
                my_day_date: None,
                source: Some("agent".to_string()),
            },
        )?;
        let root_id = root.id.clone();
        created_root_ids.push(root_id.clone());

        for sub in &item.subtasks {
            let sub_due = sub.due_date.as_deref().and_then(normalize_due_date);
            let child = task_repo::create(
                &tx,
                CreateTaskRequest {
                    title: sub.title.trim().to_string(),
                    description: Some(sub.instructions.trim().to_string()),
                    tag_ids: None,
                    parent_task_id: Some(root_id.clone()),
                    due_date: sub_due,
                    priority: None,
                    reminder: None,
                    recurrence: None,
                    my_day_date: None,
                    source: Some("agent".to_string()),
                },
            )?;
            created_subtask_ids.push(child.id);
        }
    }

    let item_count = (created_root_ids.len() + created_subtask_ids.len()) as i64;
    let result_json = serde_json::to_string(&ReceiptPayload {
        created_root_ids: created_root_ids.clone(),
        created_subtask_ids: created_subtask_ids.clone(),
    })
    .map_err(|e| AiError::new(AiErrorCode::Internal, format!("序列化回执失败: {}", e)))?;

    tx.execute(
        "INSERT INTO ai_intake_apply_receipts (operation_id, proposal_id, item_count, content_hash, result)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            operation_id,
            proposal.proposal_id,
            item_count,
            submitted_hash,
            result_json
        ],
    )?;

    tx.commit()
        .map_err(|e| AiError::new(AiErrorCode::Internal, format!("采纳事务提交失败: {}", e)))?;

    Ok(ApplyIntakeResult {
        created_root_ids,
        created_subtask_ids,
        already_applied: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::intake::{IntakeOutput, IntakeSubtaskItem};
    use crate::db::tag_repo;
    use crate::models::tag::CreateTagRequest;

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::migrations::run(&conn).unwrap();
        conn
    }

    fn sample_proposal() -> StoredIntakeProposal {
        StoredIntakeProposal {
            proposal_id: "intake-prop-1".into(),
            model_snapshot: "测试连接 (gpt-4o)".into(),
            created_at: String::new(),
            output: IntakeOutput {
                assumptions: vec![],
                tasks: vec![],
            },
        }
    }

    fn sample_tasks(tag_id: &str) -> Vec<IntakeTaskItem> {
        vec![
            IntakeTaskItem {
                title: "上线前准备".into(),
                description: "核对清单并通知团队".into(),
                priority: 3,
                due_date: Some("2026-12-25".into()),
                tag_ids: vec![tag_id.into(), "deleted-tag-id".into()],
                subtasks: vec![
                    IntakeSubtaskItem {
                        title: "执行回归测试".into(),
                        instructions: "运行前后端测试套件".into(),
                        due_date: Some("2026-12-24".into()),
                    },
                    IntakeSubtaskItem {
                        title: "更新发布说明".into(),
                        instructions: "整理 changelog".into(),
                        due_date: None,
                    },
                ],
            },
            IntakeTaskItem {
                title: "回复客户邮件".into(),
                description: String::new(),
                priority: 0,
                due_date: None,
                tag_ids: vec![],
                subtasks: vec![],
            },
        ]
    }

    #[test]
    fn creates_roots_subtasks_and_filters_deleted_tags_in_one_tx() {
        let conn = setup();
        let tag = tag_repo::create(
            &conn,
            CreateTagRequest {
                name: "工作".into(),
                color: None,
                icon: None,
                parent_tag_id: None,
            },
        )
        .unwrap();
        let proposal = sample_proposal();
        let tasks = sample_tasks(&tag.id);

        let res = apply_intake_tasks(&conn, &proposal, "op-1", &tasks).unwrap();
        assert!(!res.already_applied);
        assert_eq!(res.created_root_ids.len(), 2);
        assert_eq!(res.created_subtask_ids.len(), 2);

        let root0 = task_repo::get_by_id(&conn, &res.created_root_ids[0]).unwrap().unwrap();
        assert_eq!(root0.title, "上线前准备");
        assert_eq!(root0.priority, 3);
        assert_eq!(root0.due_date.as_deref(), Some("2026-12-25"));
        assert_eq!(root0.tag_ids, vec![tag.id]);
        assert_eq!(root0.source.as_deref(), Some("agent"));

        let children = task_repo::get_children(&conn, &root0.id).unwrap();
        assert_eq!(children.len(), 2);
        assert!(children.iter().all(|c| c.source.as_deref() == Some("agent")));
        assert_eq!(children[0].due_date.as_deref(), Some("2026-12-24"));
    }

    #[test]
    fn duplicate_operation_is_idempotent_and_conflict_is_rejected() {
        let conn = setup();
        let proposal = sample_proposal();
        let tasks = sample_tasks("non-existent");

        let first = apply_intake_tasks(&conn, &proposal, "op-1", &tasks).unwrap();
        let second = apply_intake_tasks(&conn, &proposal, "op-1", &tasks).unwrap();
        assert!(second.already_applied);
        assert_eq!(first.created_root_ids, second.created_root_ids);
        assert_eq!(first.created_subtask_ids, second.created_subtask_ids);

        // 同 operation_id 不同内容 → 冲突
        let mut changed = tasks.clone();
        changed[0].title = "篡改标题".into();
        let err = apply_intake_tasks(&conn, &proposal, "op-1", &changed).unwrap_err();
        assert_eq!(err.code, AiErrorCode::ApplyConflict);

        // 同 proposal_id 新 operation_id → 冲突
        let err2 = apply_intake_tasks(&conn, &proposal, "op-2", &tasks).unwrap_err();
        assert_eq!(err2.code, AiErrorCode::ApplyConflict);
    }
}
