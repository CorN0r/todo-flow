use std::collections::BTreeMap;

use rusqlite::Connection;
use serde::Serialize;

use crate::error::AppError;
use crate::AppState;

#[derive(Debug, Serialize)]
pub struct DashboardStats {
    pub total_tasks: i64,
    pub completed_tasks: i64,
    pub incomplete_tasks: i64,
    pub overdue_tasks: i64,
    pub suspended_tasks: i64,
    pub abandoned_tasks: i64,
    pub today_completed: i64,
    pub today_total: i64,
    pub untagged_tasks: i64,
    pub untagged_completed: i64,
    pub completion_by_date: Vec<DayCount>,
    pub daily_activity: Vec<DailyActivity>,
    pub tasks_by_tag: Vec<TagCount>,
    pub habit_logs_recent: Vec<HabitRecentLog>,
}

#[derive(Debug, Serialize)]
pub struct DayCount {
    pub date: String,
    pub completed: i64,
}

#[derive(Debug, Serialize)]
pub struct DailyActivity {
    pub date: String,
    pub completed: i64,
    pub created: i64,
    pub habit_logs: i64,
}

#[derive(Debug, Serialize)]
pub struct TagCount {
    pub tag_id: String,
    pub tag_name: String,
    pub tag_color: String,
    pub count: i64,
    pub completed_count: i64,
    pub incomplete_count: i64,
}

#[derive(Debug, Serialize)]
pub struct HabitRecentLog {
    pub habit_id: String,
    pub log_date: String,
}

#[tauri::command]
pub fn get_dashboard_stats(state: tauri::State<'_, AppState>) -> Result<DashboardStats, AppError> {
    let conn = state.db()?;
    get_dashboard_stats_impl(&conn)
}

fn get_dashboard_stats_impl(conn: &Connection) -> Result<DashboardStats, AppError> {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();

    let total_tasks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks
         WHERE is_archived = 0 AND deleted_at IS NULL AND parent_task_id IS NULL",
        [],
        |row| row.get(0),
    )?;

    // 严格口径：已放弃任务不计入已完成（与日/周回顾和筛选视图一致）
    let completed_tasks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks
         WHERE is_archived = 0 AND deleted_at IS NULL
           AND is_completed = 1 AND is_abandoned = 0 AND parent_task_id IS NULL",
        [],
        |row| row.get(0),
    )?;

    let incomplete_tasks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks
         WHERE is_archived = 0 AND deleted_at IS NULL
           AND is_completed = 0 AND is_abandoned = 0 AND parent_task_id IS NULL",
        [],
        |row| row.get(0),
    )?;

    let overdue_tasks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks
         WHERE is_archived = 0 AND deleted_at IS NULL
           AND is_completed = 0 AND is_abandoned = 0
           AND due_date IS NOT NULL AND substr(due_date, 1, 10) < ?1
           AND parent_task_id IS NULL",
        [&today],
        |row| row.get(0),
    )?;

    let suspended_tasks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks
         WHERE is_archived = 0 AND deleted_at IS NULL
           AND is_completed = 0 AND is_abandoned = 0 AND is_suspended = 1
           AND parent_task_id IS NULL",
        [],
        |row| row.get(0),
    )?;

    let abandoned_tasks: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks
         WHERE is_archived = 0 AND deleted_at IS NULL
           AND is_abandoned = 1 AND parent_task_id IS NULL",
        [],
        |row| row.get(0),
    )?;

    // 完成日期优先取 task_state_events 中最新 complete 事件的本地日期，
    // 兼容无事件记录的早期任务（回退到 substr(updated_at, 1, 10)）。
    let today_completed: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks t
         WHERE t.is_archived = 0 AND t.deleted_at IS NULL
           AND t.is_completed = 1 AND t.is_abandoned = 0 AND t.parent_task_id IS NULL
           AND COALESCE(
             (SELECT MAX(e.local_date) FROM task_state_events e
              WHERE e.task_id = t.id AND e.transition = 'complete'),
             substr(t.updated_at, 1, 10)
           ) = ?1",
        [&today],
        |row| row.get(0),
    )?;

    let today_total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks t
         WHERE t.is_archived = 0 AND t.deleted_at IS NULL AND t.parent_task_id IS NULL
           AND (
             substr(t.due_date, 1, 10) = ?1
             OR (t.is_completed = 1 AND t.is_abandoned = 0 AND COALESCE(
               (SELECT MAX(e.local_date) FROM task_state_events e
                WHERE e.task_id = t.id AND e.transition = 'complete'),
               substr(t.updated_at, 1, 10)
             ) = ?1)
           )",
        [&today],
        |row| row.get(0),
    )?;

    // 84 天（12 周）每日完成/新建/习惯活动聚合
    let mut activity_map: BTreeMap<String, (i64, i64, i64)> = BTreeMap::new();

    {
        let mut stmt = conn.prepare(
            "SELECT completed_date, COUNT(*) FROM (
               SELECT COALESCE(
                 (SELECT MAX(e.local_date) FROM task_state_events e
                  WHERE e.task_id = t.id AND e.transition = 'complete'),
                 substr(t.updated_at, 1, 10)
               ) AS completed_date
               FROM tasks t
               WHERE t.is_archived = 0 AND t.deleted_at IS NULL
                 AND t.is_completed = 1 AND t.is_abandoned = 0 AND t.parent_task_id IS NULL
             )
             WHERE completed_date >= date(?1, '-83 days') AND completed_date <= ?1
             GROUP BY completed_date
             ORDER BY completed_date",
        )?;
        let rows = stmt.query_map([&today], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        for (date, count) in rows.flatten() {
            activity_map.entry(date).or_insert((0, 0, 0)).0 = count;
        }
    }

    {
        let mut stmt = conn.prepare(
            "SELECT substr(created_at, 1, 10) AS d, COUNT(*)
             FROM tasks
             WHERE is_archived = 0 AND deleted_at IS NULL AND parent_task_id IS NULL
               AND substr(created_at, 1, 10) >= date(?1, '-83 days')
               AND substr(created_at, 1, 10) <= ?1
             GROUP BY d
             ORDER BY d",
        )?;
        let rows = stmt.query_map([&today], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        for (date, count) in rows.flatten() {
            activity_map.entry(date).or_insert((0, 0, 0)).1 = count;
        }
    }

    {
        let mut stmt = conn.prepare(
            "SELECT hl.log_date, COUNT(*)
             FROM habit_logs hl
             INNER JOIN habits h ON h.id = hl.habit_id AND h.deleted_at IS NULL
             WHERE hl.deleted_at IS NULL
               AND hl.log_date >= date(?1, '-83 days')
               AND hl.log_date <= ?1
             GROUP BY hl.log_date
             ORDER BY hl.log_date",
        )?;
        let rows = stmt.query_map([&today], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        for (date, count) in rows.flatten() {
            activity_map.entry(date).or_insert((0, 0, 0)).2 = count;
        }
    }

    let week_cutoff: String = conn.query_row("SELECT date(?1, '-6 days')", [&today], |r| r.get(0))?;

    let completion_by_date: Vec<DayCount> = activity_map
        .iter()
        .filter(|(d, (completed, _, _))| d.as_str() >= week_cutoff.as_str() && *completed > 0)
        .map(|(date, (completed, _, _))| DayCount {
            date: date.clone(),
            completed: *completed,
        })
        .collect();

    let daily_activity: Vec<DailyActivity> = activity_map
        .into_iter()
        .map(|(date, (completed, created, habit_logs))| DailyActivity {
            date,
            completed,
            created,
            habit_logs,
        })
        .collect();

    // 标签分布（含已完成与待办拆解）
    let tasks_by_tag: Vec<TagCount> = {
        let mut stmt = conn.prepare(
            "SELECT t.id, t.name, t.color,
                    COUNT(tk.id) AS total_cnt,
                    COALESCE(SUM(CASE WHEN tk.is_completed = 1 THEN 1 ELSE 0 END), 0) AS done_cnt,
                    COALESCE(SUM(CASE WHEN tk.is_completed = 0 THEN 1 ELSE 0 END), 0) AS todo_cnt
             FROM tags t
             LEFT JOIN task_tags tt ON tt.tag_id = t.id
             LEFT JOIN tasks tk ON tk.id = tt.task_id
               AND tk.is_archived = 0 AND tk.deleted_at IS NULL
               AND tk.is_abandoned = 0 AND tk.parent_task_id IS NULL
             WHERE t.deleted_at IS NULL
             GROUP BY t.id
             ORDER BY total_cnt DESC, t.sort_order ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(TagCount {
                tag_id: row.get(0)?,
                tag_name: row.get(1)?,
                tag_color: row.get(2)?,
                count: row.get(3)?,
                completed_count: row.get(4)?,
                incomplete_count: row.get(5)?,
            })
        })?;
        rows.flatten().collect()
    };

    let (untagged_tasks, untagged_completed): (i64, i64) = conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(CASE WHEN tk.is_completed = 1 THEN 1 ELSE 0 END), 0)
         FROM tasks tk
         WHERE tk.is_archived = 0 AND tk.deleted_at IS NULL
           AND tk.is_abandoned = 0 AND tk.parent_task_id IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM task_tags tt
             INNER JOIN tags t ON t.id = tt.tag_id AND t.deleted_at IS NULL
             WHERE tt.task_id = tk.id
           )",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    // 最近 7 天习惯打卡明细（用于数据面板习惯矩阵）
    let habit_logs_recent: Vec<HabitRecentLog> = {
        let mut stmt = conn.prepare(
            "SELECT hl.habit_id, hl.log_date
             FROM habit_logs hl
             INNER JOIN habits h ON h.id = hl.habit_id AND h.deleted_at IS NULL
             WHERE hl.deleted_at IS NULL
               AND hl.log_date >= date(?1, '-6 days')
               AND hl.log_date <= ?1
             ORDER BY hl.log_date ASC",
        )?;
        let rows = stmt.query_map([&today], |row| {
            Ok(HabitRecentLog {
                habit_id: row.get(0)?,
                log_date: row.get(1)?,
            })
        })?;
        rows.flatten().collect()
    };

    Ok(DashboardStats {
        total_tasks,
        completed_tasks,
        incomplete_tasks,
        overdue_tasks,
        suspended_tasks,
        abandoned_tasks,
        today_completed,
        today_total,
        untagged_tasks,
        untagged_completed,
        completion_by_date,
        daily_activity,
        tasks_by_tag,
        habit_logs_recent,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations;
    use rusqlite::Connection;

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrations::run(&conn).unwrap();
        conn
    }

    #[test]
    fn test_empty_stats() {
        let conn = setup();
        let stats = get_dashboard_stats_impl(&conn).unwrap();
        assert_eq!(stats.total_tasks, 0);
        assert_eq!(stats.completed_tasks, 0);
        assert_eq!(stats.incomplete_tasks, 0);
        assert_eq!(stats.overdue_tasks, 0);
        assert_eq!(stats.suspended_tasks, 0);
        assert_eq!(stats.abandoned_tasks, 0);
        assert_eq!(stats.untagged_tasks, 0);
        assert!(stats.tasks_by_tag.is_empty());
        assert!(stats.daily_activity.is_empty());
        assert!(stats.habit_logs_recent.is_empty());
    }

    #[test]
    fn test_task_counts_and_abandoned_not_counted_as_completed() {
        let conn = setup();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed) VALUES ('t1', 'Task 1', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed) VALUES ('t2', 'Task 2', 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed, is_abandoned) VALUES ('t3', 'Abandoned', 0, 1)",
            [],
        )
        .unwrap();

        let stats = get_dashboard_stats_impl(&conn).unwrap();
        assert_eq!(stats.total_tasks, 3);
        assert_eq!(stats.completed_tasks, 1);
        assert_eq!(stats.incomplete_tasks, 1);
        assert_eq!(stats.abandoned_tasks, 1);
    }

    #[test]
    fn test_completion_uses_state_event_local_date_over_updated_at() {
        let conn = setup();
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let two_days_ago = (chrono::Local::now() - chrono::Duration::days(2))
            .format("%Y-%m-%d")
            .to_string();
        let updated_today = format!("{} 10:00:00", today);

        conn.execute(
            "INSERT INTO tasks (id, title, is_completed, created_at, updated_at)
             VALUES ('t1', 'Edited later', 1, ?1, ?2)",
            rusqlite::params![format!("{} 09:00:00", two_days_ago), updated_today],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO task_state_events
                (task_id, root_task_id, transition, occurred_at, occurred_utc, local_date, tz_offset, source, title_snapshot, root_tag_ids)
             VALUES ('t1', 't1', 'complete', ?1, '2026-01-01T00:00:00Z', ?2, '+08:00', 'gui', 'Edited later', '[]')",
            rusqlite::params![format!("{} 18:00:00", two_days_ago), two_days_ago],
        )
        .unwrap();

        let stats = get_dashboard_stats_impl(&conn).unwrap();
        assert_eq!(stats.today_completed, 0);
        let past_day = stats
            .daily_activity
            .iter()
            .find(|d| d.date == two_days_ago)
            .expect("should aggregate completion on event local_date");
        assert_eq!(past_day.completed, 1);
    }

    #[test]
    fn test_overdue_tasks() {
        let conn = setup();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed, due_date) VALUES ('t1', 'Old', 0, '2020-01-01')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed, due_date) VALUES ('t2', 'Future', 0, '2030-01-01')",
            [],
        )
        .unwrap();

        let stats = get_dashboard_stats_impl(&conn).unwrap();
        assert_eq!(stats.overdue_tasks, 1);
    }

    #[test]
    fn test_tasks_by_tag_with_completed_split() {
        let conn = setup();
        conn.execute(
            "INSERT INTO tags (id, name, color) VALUES ('l1', 'Work', '#ff0000')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tags (id, name, color) VALUES ('l2', 'Home', '#00ff00')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed) VALUES ('t1', 'Work done', 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO task_tags (task_id, tag_id) VALUES ('t1', 'l1')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed) VALUES ('t2', 'Work todo', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO task_tags (task_id, tag_id) VALUES ('t2', 'l1')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed) VALUES ('t3', 'Untagged', 0)",
            [],
        )
        .unwrap();

        let stats = get_dashboard_stats_impl(&conn).unwrap();
        assert_eq!(stats.tasks_by_tag.len(), 2);
        let work = stats
            .tasks_by_tag
            .iter()
            .find(|t| t.tag_id == "l1")
            .unwrap();
        assert_eq!(work.count, 2);
        assert_eq!(work.completed_count, 1);
        assert_eq!(work.incomplete_count, 1);
        assert_eq!(stats.untagged_tasks, 1);
        assert_eq!(stats.untagged_completed, 0);
    }

    #[test]
    fn test_ignore_subtasks_in_stats() {
        let conn = setup();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed) VALUES ('parent', 'Parent', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, title, is_completed, parent_task_id) VALUES ('child', 'Child', 0, 'parent')",
            [],
        )
        .unwrap();

        let stats = get_dashboard_stats_impl(&conn).unwrap();
        assert_eq!(stats.total_tasks, 1);
    }
}
