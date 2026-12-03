import { describe, it, expect } from 'vitest';
import { parseTaskTitle, matchTagName, matchTagNames, parseTaskInput } from '../lib/nlp';

// 固定基准时间：2026-12-02 10:00（周三，本周一为 2026-11-30）
const WED_10AM = new Date(2026, 11, 2, 10, 0, 0);
// 固定基准时间：2026-12-06 10:00（周日，本周一为 2026-11-30）
const SUN_10AM = new Date(2026, 11, 6, 10, 0, 0);
// 固定基准时间：2026-12-03 18:00（周四晚 6 点）
const THU_6PM = new Date(2026, 11, 3, 18, 0, 0);
// 月末：2026-01-31 10:00（下月为 2 月 28 天）
const JAN_31 = new Date(2026, 0, 31, 10, 0, 0);
// 跨年夜间：2026-12-31 23:30
const YEAR_END_LATE = new Date(2026, 11, 31, 23, 30, 0);

describe('parseTaskTitle - 核心日期与自然周语义', () => {
  describe('纯文本与空白', () => {
    it('returns input as title with no extra fields', () => {
      const r = parseTaskTitle('Buy groceries', { now: WED_10AM });
      expect(r.title).toBe('Buy groceries');
      expect(r.dueDate).toBeNull();
      expect(r.priority).toBeNull();
      expect(r.recurrence).toBeNull();
      expect(r.tagName).toBeNull();
      expect(r.tagNames).toEqual([]);
      expect(r.reminder).toBeNull();
      expect(r.spans).toEqual([]);
    });

    it('trims whitespace', () => {
      expect(parseTaskTitle('  hello  ', { now: WED_10AM }).title).toBe('hello');
    });
  });

  describe('相对日关键词', () => {
    it('今天 / 明天 / 后天 / 大后天 精确日期校验', () => {
      expect(parseTaskTitle('今天开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-02',
        reminderOffset: null,
      });
      expect(parseTaskTitle('明天买菜', { now: WED_10AM })).toMatchObject({
        title: '买菜',
        dueDate: '2026-12-03',
      });
      expect(parseTaskTitle('后天交报告', { now: WED_10AM })).toMatchObject({
        title: '交报告',
        dueDate: '2026-12-04',
      });
      expect(parseTaskTitle('大后天旅行', { now: WED_10AM })).toMatchObject({
        title: '旅行',
        dueDate: '2026-12-05',
      });
    });

    it('支持 3天后 / 两周后 / 半个月后 / 1个月后（月末不溢出）', () => {
      expect(parseTaskTitle('3天后还书', { now: WED_10AM })).toMatchObject({
        title: '还书',
        dueDate: '2026-12-05',
      });
      expect(parseTaskTitle('三天后还书', { now: WED_10AM })).toMatchObject({
        title: '还书',
        dueDate: '2026-12-05',
      });
      expect(parseTaskTitle('两周后复诊', { now: WED_10AM })).toMatchObject({
        title: '复诊',
        dueDate: '2026-12-16',
      });
      expect(parseTaskTitle('半个月后体检', { now: WED_10AM })).toMatchObject({
        title: '体检',
        dueDate: '2026-12-17',
      });
      // 1月31日 + 1个月 → 2月28日（date-fns 安全钳位，不溢出到3月）
      expect(parseTaskTitle('1个月后复盘', { now: JAN_31 })).toMatchObject({
        title: '复盘',
        dueDate: '2026-02-28',
      });
    });
  });

  describe('自然周周历（修复「下周六识别为本周六」）', () => {
    it('周三(12-02) 基准：准确区分 本周六 / 裸周六 / 下周六 / 下下周六', () => {
      expect(parseTaskTitle('本周六聚餐', { now: WED_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-05',
      });
      expect(parseTaskTitle('这周六聚餐', { now: WED_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-05',
      });
      expect(parseTaskTitle('周六聚餐', { now: WED_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-05',
      });
      // 核心原发 Bug 验证：周三输入「下周六」必须是下自然周六 12-12，而不是本周六 12-05！
      expect(parseTaskTitle('下周六聚餐', { now: WED_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('下星期六聚餐', { now: WED_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('下下周六出游', { now: WED_10AM })).toMatchObject({
        title: '出游',
        dueDate: '2026-12-19',
      });
      expect(parseTaskTitle('下周一开始', { now: WED_10AM })).toMatchObject({
        title: '开始',
        dueDate: '2026-12-07',
      });
      expect(parseTaskTitle('下周日看电影', { now: WED_10AM })).toMatchObject({
        title: '看电影',
        dueDate: '2026-12-13',
      });
      // 周三输入已过的裸「周二」→ 自动滚动至最近即将到来的下周二 12-08
      expect(parseTaskTitle('周二评审', { now: WED_10AM })).toMatchObject({
        title: '评审',
        dueDate: '2026-12-08',
      });
      // 显式「本周二」保持本周二 12-01
      expect(parseTaskTitle('本周二补记', { now: WED_10AM })).toMatchObject({
        title: '补记',
        dueDate: '2026-12-01',
      });
      // 本周末 / 下周末 / 裸下周
      expect(parseTaskTitle('本周末打扫', { now: WED_10AM })).toMatchObject({
        title: '打扫',
        dueDate: '2026-12-05',
      });
      expect(parseTaskTitle('下周末露营', { now: WED_10AM })).toMatchObject({
        title: '露营',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('下周交方案', { now: WED_10AM })).toMatchObject({
        title: '交方案',
        dueDate: '2026-12-07',
      });
    });

    it('周日(12-06) 边界（中文周一为一周起点）：下周一=明天 12-07，下周六=12-12，下周日=12-13', () => {
      expect(parseTaskTitle('下周一晨会', { now: SUN_10AM })).toMatchObject({
        title: '晨会',
        dueDate: '2026-12-07',
      });
      expect(parseTaskTitle('下周六聚餐', { now: SUN_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('下周日复盘', { now: SUN_10AM })).toMatchObject({
        title: '复盘',
        dueDate: '2026-12-13',
      });
    });
  });

  describe('公历绝对日期、月末与非法日期拦截', () => {
    it('解析 年月日 / 月日 / 短杠斜杠 / 下个月X日 / 月底 / 下月初', () => {
      expect(parseTaskTitle('2027年1月15日年终汇报', { now: WED_10AM })).toMatchObject({
        title: '年终汇报',
        dueDate: '2027-01-15',
      });
      expect(parseTaskTitle('2026-12-25 圣诞活动', { now: WED_10AM })).toMatchObject({
        title: '圣诞活动',
        dueDate: '2026-12-25',
      });
      expect(parseTaskTitle('12月20号买礼物', { now: WED_10AM })).toMatchObject({
        title: '买礼物',
        dueDate: '2026-12-20',
      });
      // 已过月日自动滚至明年
      expect(parseTaskTitle('1月5日提交材料', { now: WED_10AM })).toMatchObject({
        title: '提交材料',
        dueDate: '2027-01-05',
      });
      expect(parseTaskTitle('12/18 团建', { now: WED_10AM })).toMatchObject({
        title: '团建',
        dueDate: '2026-12-18',
      });
      // 修复旧 Bug：「下个月5日」不再残留标题
      expect(parseTaskTitle('下个月5日交房租', { now: WED_10AM })).toMatchObject({
        title: '交房租',
        dueDate: '2027-01-05',
      });
      expect(parseTaskTitle('15号还信用卡', { now: WED_10AM })).toMatchObject({
        title: '还信用卡',
        dueDate: '2026-12-15',
      });
      expect(parseTaskTitle('月底结算', { now: WED_10AM })).toMatchObject({
        title: '结算',
        dueDate: '2026-12-31',
      });
      expect(parseTaskTitle('下月初盘点', { now: WED_10AM })).toMatchObject({
        title: '盘点',
        dueDate: '2027-01-01',
      });
    });

    it('拒绝非法日历日期，绝不静默跨月溢出', () => {
      // 1月输入「下个月30号」（2月无30日）不得溢出成 3月2日
      const r1 = parseTaskTitle('下个月30号交报告', { now: JAN_31 });
      expect(r1.dueDate).toBeNull();
      expect(r1.title).toBe('下个月30号交报告');

      const r2 = parseTaskTitle('2月30日开会', { now: WED_10AM });
      expect(r2.dueDate).toBeNull();
    });
  });

  describe('位置无关、空白/全角冒号剥离与介词清理', () => {
    it('日期在句中或句尾同样精准识别', () => {
      expect(parseTaskTitle('写周报 下周六', { now: WED_10AM })).toMatchObject({
        title: '写周报',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('找张三评审 下周六下午3点', { now: WED_10AM })).toMatchObject({
        title: '找张三评审',
        dueDate: '2026-12-12 15:00',
      });
      // 日期与时间分离也能融合
      expect(parseTaskTitle('下周六 找张三评审 下午3点', { now: WED_10AM })).toMatchObject({
        title: '找张三评审',
        dueDate: '2026-12-12 15:00',
      });
    });

    it('空格和全角冒号不再导致日期残留标题', () => {
      expect(parseTaskTitle('明天 下午 3点 开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03 15:00',
      });
      expect(parseTaskTitle('明天 15：30 开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03 15:30',
      });
    });

    it('自动清理孤立介词「在」「之前」「前」，但保护「前去/前往」', () => {
      expect(parseTaskTitle('在下周六之前交报告', { now: WED_10AM })).toMatchObject({
        title: '交报告',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('下周六前交报告', { now: WED_10AM })).toMatchObject({
        title: '交报告',
        dueDate: '2026-12-12',
      });
      expect(parseTaskTitle('明天前去参观展馆', { now: WED_10AM })).toMatchObject({
        title: '前去参观展馆',
        dueDate: '2026-12-03',
      });
      expect(parseTaskTitle('周五前往上海出差', { now: WED_10AM })).toMatchObject({
        title: '前往上海出差',
        dueDate: '2026-12-04',
      });
    });
  });

  describe('时间解析、智能作息推断、过时顺延与时刻自动提醒', () => {
    it('支持中文数字、半/一刻/三刻/整与明确时段边界', () => {
      expect(parseTaskTitle('明天下午三点半开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03 15:30',
        reminderOffset: '0m',
        reminderAuto: true,
      });
      expect(parseTaskTitle('明天早上八点一刻出发', { now: WED_10AM })).toMatchObject({
        title: '出发',
        dueDate: '2026-12-03 08:15',
      });
      expect(parseTaskTitle('明天晚上九点三刻复盘', { now: WED_10AM })).toMatchObject({
        title: '复盘',
        dueDate: '2026-12-03 21:45',
      });
      expect(parseTaskTitle('明天上午十点整汇报', { now: WED_10AM })).toMatchObject({
        title: '汇报',
        dueDate: '2026-12-03 10:00',
      });
      // 修复旧 Bug：中午11点 = 11:00，不再是 23:00
      expect(parseTaskTitle('明天中午11点订餐', { now: WED_10AM })).toMatchObject({
        title: '订餐',
        dueDate: '2026-12-03 11:00',
      });
      expect(parseTaskTitle('明天中午12点吃饭', { now: WED_10AM })).toMatchObject({
        title: '吃饭',
        dueDate: '2026-12-03 12:00',
      });
      expect(parseTaskTitle('今晚12点提交', { now: WED_10AM })).toMatchObject({
        title: '提交',
        dueDate: '2026-12-02 23:59',
      });
    });

    it('今早 / 今晚 / 明早 / 明晚 正确继承隐含时段（不拆碎「今/明」）', () => {
      expect(parseTaskTitle('今晚8点聚餐', { now: WED_10AM })).toMatchObject({
        title: '聚餐',
        dueDate: '2026-12-02 20:00',
        reminderOffset: '0m',
      });
      expect(parseTaskTitle('明晚9点半打电话', { now: WED_10AM })).toMatchObject({
        title: '打电话',
        dueDate: '2026-12-03 21:30',
      });
      expect(parseTaskTitle('明早6点起床', { now: WED_10AM })).toMatchObject({
        title: '起床',
        dueDate: '2026-12-03 06:00',
      });
      expect(parseTaskTitle('今晚健身', { now: WED_10AM })).toMatchObject({
        title: '健身',
        dueDate: '2026-12-02 20:00',
      });
      expect(parseTaskTitle('明天下午开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03 14:00',
      });
    });

    it('智能作息推断（1–6 点默认下午，7–12 点默认上午/中午，前导零与凌晨保持 24h）', () => {
      expect(parseTaskTitle('明天3点取快递', { now: WED_10AM })).toMatchObject({
        title: '取快递',
        dueDate: '2026-12-03 15:00',
        reminderOffset: '0m',
      });
      expect(parseTaskTitle('下周六8点出发', { now: WED_10AM })).toMatchObject({
        title: '出发',
        dueDate: '2026-12-12 08:00',
      });
      expect(parseTaskTitle('明天凌晨3点看球', { now: WED_10AM })).toMatchObject({
        title: '看球',
        dueDate: '2026-12-03 03:00',
      });
      expect(parseTaskTitle('明天03:00部署发布', { now: WED_10AM })).toMatchObject({
        title: '部署发布',
        dueDate: '2026-12-03 03:00',
      });
    });

    it('仅输入时间无日期：未过附着今天、已过顺延明天、有非今天上下文附着上下文', () => {
      // 上午 10:00 说「下午3点」→ 今天 15:00
      expect(parseTaskTitle('下午3点开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-02 15:00',
        hasExplicitDate: false,
        hasExplicitTime: true,
        reminderOffset: '0m',
      });
      // 晚上 18:00 说「下午3点」→ 自动顺延到明天 15:00
      expect(parseTaskTitle('下午3点开会', { now: THU_6PM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-04 15:00',
      });
      // 在具体某天（非今天）上下文中输入「下午3点」→ 附着到上下文日期
      expect(
        parseTaskTitle('下午3点开会', { now: THU_6PM, baseDate: '2026-12-10' }),
      ).toMatchObject({
        title: '开会',
        dueDate: '2026-12-10 15:00',
      });
    });

    it('相对时长偏移（支持跨日跨年）', () => {
      expect(parseTaskTitle('半小时后开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-02 10:30',
        reminderOffset: '0m',
      });
      expect(parseTaskTitle('2小时后汇报', { now: YEAR_END_LATE })).toMatchObject({
        title: '汇报',
        dueDate: '2027-01-01 01:30',
      });
      expect(parseTaskTitle('1个半小时后关火', { now: WED_10AM })).toMatchObject({
        title: '关火',
        dueDate: '2026-12-02 11:30',
      });
    });
  });

  describe('周期与周期提醒（句首/句中/句尾 + 锚点首日推导）', () => {
    it('每天早上9点吃药 → 推导周期 + 首日时刻 + 自动到期提醒', () => {
      // 10:00 录入「每天早上9点吃药」→ 今天 09:00 已过，首次顺延至明天 09:00
      expect(parseTaskTitle('每天早上9点吃药', { now: WED_10AM })).toMatchObject({
        title: '吃药',
        dueDate: '2026-12-03 09:00',
        recurrence: '{"type":"daily","interval":1}',
        reminderOffset: '0m',
        reminderAuto: true,
      });
    });

    it('每周五下午5点提醒我写周报 → 推导最近周五 + 17:00 + weekly + 显式提醒', () => {
      expect(parseTaskTitle('每周五下午5点提醒我写周报', { now: WED_10AM })).toMatchObject({
        title: '写周报',
        dueDate: '2026-12-04 17:00',
        recurrence: '{"type":"weekly","interval":1}',
        reminderOffset: '0m',
        reminderAuto: false,
      });
    });

    it('每两周周一提前1小时提醒开复盘会 → 推导最近周一 + weekly/2 + -1h', () => {
      expect(parseTaskTitle('每两周周一提前1小时提醒开复盘会', { now: WED_10AM })).toMatchObject({
        title: '开复盘会',
        dueDate: '2026-12-07',
        recurrence: '{"type":"weekly","interval":2}',
        reminderOffset: '-1h',
        reminderAuto: false,
      });
    });

    it('每月15号还信用卡 & 每年10月1日庆祝 & 隔天浇花 & 句尾兼容', () => {
      expect(parseTaskTitle('每月15号还信用卡', { now: WED_10AM })).toMatchObject({
        title: '还信用卡',
        dueDate: '2026-12-15',
        recurrence: '{"type":"monthly","interval":1}',
      });
      expect(parseTaskTitle('每年10月1日去旅游', { now: WED_10AM })).toMatchObject({
        title: '去旅游',
        dueDate: '2027-10-01',
        recurrence: '{"type":"yearly","interval":1}',
      });
      expect(parseTaskTitle('隔天浇花', { now: WED_10AM })).toMatchObject({
        title: '浇花',
        recurrence: '{"type":"daily","interval":2}',
      });
      expect(parseTaskTitle('吃药每3天', { now: WED_10AM })).toMatchObject({
        title: '吃药',
        recurrence: '{"type":"daily","interval":3}',
      });
      expect(parseTaskTitle('每三个月换滤芯', { now: WED_10AM })).toMatchObject({
        title: '换滤芯',
        recurrence: '{"type":"monthly","interval":3}',
      });
      expect(parseTaskTitle('健身每天', { now: WED_10AM })).toMatchObject({
        title: '健身',
        recurrence: '{"type":"daily","interval":1}',
      });
    });

    it('显式提前 N 分钟提醒（预设与非预设 custom:）', () => {
      expect(parseTaskTitle('明天下午3点提前半小时提醒开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03 15:00',
        reminderOffset: '-30m',
        reminderAuto: false,
      });
      expect(parseTaskTitle('明天下午3点提前15分钟提醒开会', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03 15:00',
        reminderOffset: 'custom:2026-12-03 14:45',
        reminderAuto: false,
      });
    });
  });

  describe('黄金边界：显式多 #标签 & 极简独立半角 !', () => {
    it('支持多个 #标签，遇中文逗号停止不吞后续文本', () => {
      const r = parseTaskTitle('评审原型 #工作 #前端，下周六交付', { now: WED_10AM });
      expect(r.title).toBe('评审原型 交付');
      expect(r.tagNames).toEqual(['工作', '前端']);
      expect(r.tagName).toBe('工作');
      expect(r.dueDate).toBe('2026-12-12');
    });

    it('极简优先级：仅独立空白分隔的半角 !–!!!!，不误伤中文感叹号与 p1/紧急', () => {
      expect(parseTaskTitle('Buy milk !', { now: WED_10AM })).toMatchObject({
        title: 'Buy milk',
        priority: 1,
      });
      expect(parseTaskTitle('明天开会 !! #工作', { now: WED_10AM })).toMatchObject({
        title: '开会',
        dueDate: '2026-12-03',
        priority: 2,
        tagNames: ['工作'],
      });
      expect(parseTaskTitle('Critical issue !!!!', { now: WED_10AM })).toMatchObject({
        title: 'Critical issue',
        priority: 4,
      });
      // 不应触发优先级
      expect(parseTaskTitle('Hello! World', { now: WED_10AM }).priority).toBeNull();
      expect(parseTaskTitle('一定要带护照！', { now: WED_10AM }).priority).toBeNull();
      expect(parseTaskTitle('整理紧急联系人名单 p1', { now: WED_10AM }).priority).toBeNull();
    });
  });

  describe('防误伤保护与 Span 点击抑制', () => {
    it('保护书名号、引号、URL、C#、版本号、#编号、一点/两点、号楼/号线、进度分数', () => {
      expect(parseTaskTitle('阅读《明天会更好》', { now: WED_10AM })).toMatchObject({
        title: '阅读《明天会更好》',
        dueDate: null,
      });
      expect(parseTaskTitle('整理「每月汇报」模板', { now: WED_10AM })).toMatchObject({
        title: '整理「每月汇报」模板',
        recurrence: null,
      });
      expect(parseTaskTitle('学习 C# 教程并修复 #123 缺陷', { now: WED_10AM })).toMatchObject({
        title: '学习 C# 教程并修复 #123 缺陷',
        tagNames: [],
      });
      expect(parseTaskTitle('发布 v1.2 版本并完成 1/3 项检查', { now: WED_10AM })).toMatchObject({
        title: '发布 v1.2 版本并完成 1/3 项检查',
        dueDate: null,
      });
      expect(parseTaskTitle('买一点水果和早点回来', { now: WED_10AM })).toMatchObject({
        title: '买一点水果和早点回来',
        dueDate: null,
      });
      expect(parseTaskTitle('讨论这两点意见', { now: WED_10AM })).toMatchObject({
        title: '讨论这两点意见',
        dueDate: null,
      });
      expect(parseTaskTitle('去3号楼坐2号线', { now: WED_10AM })).toMatchObject({
        title: '去3号楼坐2号线',
        dueDate: null,
      });
      expect(parseTaskTitle('修复提醒弹窗和下午茶菜单', { now: WED_10AM })).toMatchObject({
        title: '修复提醒弹窗和下午茶菜单',
        dueDate: null,
        reminderOffset: null,
      });
      // 不应吞掉数字「123号」里的「12」作为分钟
      expect(parseTaskTitle('明天9点去123号院', { now: WED_10AM })).toMatchObject({
        title: '去123号院',
        dueDate: '2026-12-03 09:00',
      });
    });

    it('通过 suppressedKeys 精准撤销单条识别并还原为纯文本', () => {
      const first = parseTaskTitle('下周六下午3点交报告 #工作', { now: WED_10AM });
      expect(first.dueDate).toBe('2026-12-12 15:00');
      expect(first.title).toBe('交报告');

      const dtSpan = first.spans.find((s) => s.kind === 'datetime')!;
      expect(dtSpan).toBeDefined();

      const reverted = parseTaskTitle('下周六下午3点交报告 #工作', {
        now: WED_10AM,
        suppressedKeys: new Set([dtSpan.key]),
      });
      expect(reverted.dueDate).toBeNull();
      expect(reverted.reminderOffset).toBeNull();
      expect(reverted.title).toBe('下周六下午3点交报告');
      expect(reverted.tagNames).toEqual(['工作']);
    });
  });

  describe('英文基础表达兼容', () => {
    it('supports tomorrow / next sat / 3pm / daily', () => {
      expect(parseTaskTitle('Review PR tomorrow 3pm #devops', { now: WED_10AM })).toMatchObject({
        title: 'Review PR',
        dueDate: '2026-12-03 15:00',
        tagNames: ['devops'],
      });
      expect(parseTaskTitle('Sync team next sat daily', { now: WED_10AM })).toMatchObject({
        title: 'Sync team',
        dueDate: '2026-12-12',
        recurrence: '{"type":"daily","interval":1}',
      });
    });
  });
});

describe('matchTagName / matchTagNames / parseTaskInput', () => {
  const tags = [
    { id: 't1', name: '工作' },
    { id: 't2', name: '生活' },
    { id: 't3', name: 'DevOps' },
  ];

  it('matches exact and case-insensitive tag names', () => {
    expect(matchTagName('工作', tags)).toBe('t1');
    expect(matchTagName('devops', tags)).toBe('t3');
    expect(matchTagName('未知', tags)).toBeUndefined();
    expect(matchTagName(null, tags)).toBeUndefined();
  });

  it('returns multi-tag matchedIds and unmatchedNames', () => {
    expect(matchTagNames(['工作', 'devops', '未知'], tags)).toEqual({
      matchedIds: ['t1', 't3'],
      unmatchedNames: ['未知'],
    });
    const parsed = parseTaskInput('开会 #工作 #devops #未知', tags, { now: WED_10AM });
    expect(parsed.tagId).toBe('t1');
    expect(parsed.tagIds).toEqual(['t1', 't3']);
    expect(parsed.unmatchedTagNames).toEqual(['未知']);
  });
});
