export type SettingsMap = Record<string, string>;

export interface DailyActivityPoint {
  date: string;
  completed: number;
  created: number;
  habit_logs: number;
}

export interface TagStatsItem {
  tag_id: string;
  tag_name: string;
  tag_color: string;
  count: number;
  completed_count?: number;
  incomplete_count?: number;
}

export interface HabitRecentLog {
  habit_id: string;
  log_date: string;
}

export interface DashboardStats {
  total_tasks: number;
  completed_tasks: number;
  incomplete_tasks: number;
  overdue_tasks: number;
  suspended_tasks: number;
  abandoned_tasks: number;
  today_completed: number;
  today_total: number;
  untagged_tasks?: number;
  untagged_completed?: number;
  completion_by_date: { date: string; completed: number }[];
  daily_activity?: DailyActivityPoint[];
  tasks_by_tag: TagStatsItem[];
  habit_logs_recent?: HabitRecentLog[];
}
