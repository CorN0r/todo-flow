use chrono::Local;
use rusqlite::Connection;

/// 当前应用最新的数据库结构版本(`user_version`)。文件校验据此拒绝来自更新版本的数据库。
pub const LATEST_USER_VERSION: i32 = 20;

pub fn run(conn: &Connection) -> Result<(), rusqlite::Error> {
    let current_version: i32 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;

    if current_version < 1 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS lists (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                color       TEXT NOT NULL DEFAULT '#6366f1',
                icon        TEXT NOT NULL DEFAULT 'list',
                sort_order  INTEGER NOT NULL DEFAULT 0,
                created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                updated_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id              TEXT PRIMARY KEY,
                title           TEXT NOT NULL,
                description     TEXT NOT NULL DEFAULT '',
                is_completed    INTEGER NOT NULL DEFAULT 0,
                is_archived     INTEGER NOT NULL DEFAULT 0,
                priority        INTEGER NOT NULL DEFAULT 0,
                due_date        TEXT,
                reminder        TEXT,
                list_id         TEXT,
                parent_task_id  TEXT,
                sort_order      INTEGER NOT NULL DEFAULT 0,
                recurrence      TEXT,
                created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                updated_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE SET NULL,
                FOREIGN KEY (parent_task_id) REFERENCES tasks(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS attachments (
                id              TEXT PRIMARY KEY,
                task_id         TEXT NOT NULL,
                original_name   TEXT NOT NULL,
                storage_name    TEXT NOT NULL,
                mime_type       TEXT NOT NULL,
                file_size       INTEGER NOT NULL,
                thumbnail_name  TEXT,
                created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_tasks_list_id        ON tasks(list_id);
            CREATE INDEX IF NOT EXISTS idx_tasks_parent_task_id ON tasks(parent_task_id);
            CREATE INDEX IF NOT EXISTS idx_tasks_due_date       ON tasks(due_date);
            CREATE INDEX IF NOT EXISTS idx_tasks_is_completed   ON tasks(is_completed);
            CREATE INDEX IF NOT EXISTS idx_tasks_list_completed ON tasks(list_id, is_completed);
            CREATE INDEX IF NOT EXISTS idx_attachments_task_id  ON attachments(task_id);",
        )?;

        conn.pragma_update(None, "user_version", 1)?;
    }

    if current_version < 2 {
        conn.execute_batch(
            "ALTER TABLE tasks ADD COLUMN my_day_date TEXT;

            CREATE INDEX IF NOT EXISTS idx_tasks_my_day ON tasks(my_day_date);",
        )?;
        conn.pragma_update(None, "user_version", 2)?;
    }

    if current_version < 3 {
        conn.execute_batch(
            "ALTER TABLE tasks ADD COLUMN reminded INTEGER NOT NULL DEFAULT 0;
             CREATE INDEX IF NOT EXISTS idx_tasks_reminder ON tasks(reminder);",
        )?;
        conn.pragma_update(None, "user_version", 3)?;
    }

    if current_version < 4 {
        conn.execute_batch(
            "DROP INDEX IF EXISTS idx_tasks_list_id;
             DROP INDEX IF EXISTS idx_tasks_list_completed;
             ALTER TABLE lists RENAME TO tags;
             ALTER TABLE tasks RENAME COLUMN list_id TO tag_id;
             CREATE INDEX IF NOT EXISTS idx_tasks_tag_id        ON tasks(tag_id);
             CREATE INDEX IF NOT EXISTS idx_tasks_tag_completed ON tasks(tag_id, is_completed);",
        )?;
        conn.pragma_update(None, "user_version", 4)?;
    }

    if current_version < 5 {
        conn.execute_batch(
            "CREATE INDEX IF NOT EXISTS idx_tasks_updated_at ON tasks(updated_at);
             CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name_unique ON tags(name);",
        )?;
        conn.pragma_update(None, "user_version", 5)?;
    }

    if current_version < 6 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS habits (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                color       TEXT NOT NULL DEFAULT '#7C72F6',
                icon        TEXT NOT NULL DEFAULT 'check-circle',
                frequency   TEXT NOT NULL DEFAULT 'daily',
                target_count INTEGER NOT NULL DEFAULT 1,
                sort_order  INTEGER NOT NULL DEFAULT 0,
                created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                updated_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE TABLE IF NOT EXISTS habit_logs (
                id          TEXT PRIMARY KEY,
                habit_id    TEXT NOT NULL,
                log_date    TEXT NOT NULL,
                count       INTEGER NOT NULL DEFAULT 1,
                note        TEXT NOT NULL DEFAULT '',
                created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
                UNIQUE(habit_id, log_date)
            );

            CREATE INDEX IF NOT EXISTS idx_habit_logs_habit ON habit_logs(habit_id);
            CREATE INDEX IF NOT EXISTS idx_habit_logs_date ON habit_logs(log_date);",
        )?;
        conn.pragma_update(None, "user_version", 6)?;
    }

    if current_version < 7 {
        conn.execute_batch(
            "ALTER TABLE tags ADD COLUMN parent_tag_id TEXT REFERENCES tags(id) ON DELETE SET NULL;
             CREATE INDEX IF NOT EXISTS idx_tags_parent ON tags(parent_tag_id);",
        )?;
        conn.pragma_update(None, "user_version", 7)?;
    }

    if current_version < 8 {
        conn.execute_batch(
            "ALTER TABLE tasks ADD COLUMN is_suspended INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE tasks ADD COLUMN is_abandoned INTEGER NOT NULL DEFAULT 0;
             CREATE INDEX IF NOT EXISTS idx_tasks_is_suspended ON tasks(is_suspended);
             CREATE INDEX IF NOT EXISTS idx_tasks_is_abandoned ON tasks(is_abandoned);",
        )?;
        conn.pragma_update(None, "user_version", 8)?;
    }

    if current_version < 9 {
        conn.execute_batch(
            "ALTER TABLE tasks ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;
             CREATE INDEX IF NOT EXISTS idx_tasks_is_pinned ON tasks(is_pinned);",
        )?;
        conn.pragma_update(None, "user_version", 9)?;
    }

    if current_version < 10 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS task_reminders (
                id              TEXT PRIMARY KEY,
                task_id         TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                offset          TEXT NOT NULL,
                reminder_time   TEXT NOT NULL,
                reminded        INTEGER NOT NULL DEFAULT 0,
                created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );

            CREATE INDEX IF NOT EXISTS idx_task_reminders_task ON task_reminders(task_id);
            CREATE INDEX IF NOT EXISTS idx_task_reminders_time ON task_reminders(reminder_time, reminded);

            INSERT INTO task_reminders (id, task_id, offset, reminder_time, reminded)
            SELECT hex(randomblob(16)),
                   id,
                   CASE
                       WHEN due_date IS NOT NULL AND reminder IS NOT NULL AND reminder = due_date || ' 09:00' THEN '0m'
                       WHEN reminder IS NOT NULL THEN 'custom:' || reminder
                       ELSE 'custom:'
                   END,
                   CASE
                       WHEN reminder IS NOT NULL AND reminder LIKE '____-__-__T__:__' THEN replace(reminder, 'T', ' ')
                       ELSE reminder
                   END,
                   reminded
            FROM tasks
            WHERE reminder IS NOT NULL AND reminder != '';",
        )?;
        conn.pragma_update(None, "user_version", 10)?;
    }

    if current_version < 11 {
        let default_shortcuts = r#"{"global-show-window":{"keys":"Ctrl+Shift+T","enabled":true},"command-palette":{"keys":"Ctrl+K","enabled":true},"toggle-sidebar":{"keys":"Ctrl+B","enabled":true},"new-task":{"keys":"N","enabled":true}}"#;
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('keyboard_shortcuts', ?1)",
            rusqlite::params![default_shortcuts],
        )?;
        conn.pragma_update(None, "user_version", 11)?;
    }

    // v12: Convert existing UTC timestamps to local time
    if current_version < 12 {
        // Convert tasks created_at and updated_at from UTC to local time
        conn.execute(
            "UPDATE tasks SET created_at = datetime(created_at, 'localtime'), updated_at = datetime(updated_at, 'localtime')",
            [],
        )?;
        // Convert tags created_at and updated_at
        conn.execute(
            "UPDATE tags SET created_at = datetime(created_at, 'localtime'), updated_at = datetime(updated_at, 'localtime')",
            [],
        )?;
        // Convert habits created_at and updated_at
        conn.execute(
            "UPDATE habits SET created_at = datetime(created_at, 'localtime'), updated_at = datetime(updated_at, 'localtime')",
            [],
        )?;
        // Convert habit_logs created_at
        conn.execute(
            "UPDATE habit_logs SET created_at = datetime(created_at, 'localtime')",
            [],
        )?;
        // Convert task_reminders created_at
        conn.execute(
            "UPDATE task_reminders SET created_at = datetime(created_at, 'localtime')",
            [],
        )?;
        // Convert attachments created_at
        conn.execute(
            "UPDATE attachments SET created_at = datetime(created_at, 'localtime')",
            [],
        )?;

        conn.pragma_update(None, "user_version", 12)?;
    }

    if current_version < 13 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sync_meta (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sync_operations (
                op_id          TEXT PRIMARY KEY,
                entity_type    TEXT NOT NULL,
                entity_id      TEXT NOT NULL,
                operation      TEXT NOT NULL,
                base_revision  INTEGER,
                payload        TEXT NOT NULL,
                client_time    TEXT NOT NULL,
                device_id      TEXT NOT NULL,
                status         TEXT NOT NULL DEFAULT 'pending',
                retry_count    INTEGER NOT NULL DEFAULT 0,
                last_error     TEXT,
                created_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                updated_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                CHECK(entity_type IN ('task', 'task_reminder', 'tag', 'attachment', 'habit', 'habit_log', 'setting')),
                CHECK(operation IN ('create', 'update', 'reorder', 'delete')),
                CHECK(status IN ('pending', 'syncing', 'acked', 'failed'))
            );

            CREATE TABLE IF NOT EXISTS sync_conflicts (
                id             TEXT PRIMARY KEY,
                entity_type    TEXT NOT NULL,
                entity_id      TEXT NOT NULL,
                local_payload  TEXT NOT NULL,
                remote_payload TEXT NOT NULL,
                created_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                resolved_at    TEXT,
                CHECK(entity_type IN ('task', 'task_reminder', 'tag', 'attachment', 'habit', 'habit_log', 'setting'))
            );

            ALTER TABLE tasks ADD COLUMN deleted_at TEXT;
            ALTER TABLE tasks ADD COLUMN server_revision INTEGER;
            ALTER TABLE tasks ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE tasks ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE tasks ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            ALTER TABLE task_reminders ADD COLUMN deleted_at TEXT;
            ALTER TABLE task_reminders ADD COLUMN server_revision INTEGER;
            ALTER TABLE task_reminders ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE task_reminders ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE task_reminders ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            ALTER TABLE tags ADD COLUMN deleted_at TEXT;
            ALTER TABLE tags ADD COLUMN server_revision INTEGER;
            ALTER TABLE tags ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE tags ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE tags ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            ALTER TABLE attachments ADD COLUMN deleted_at TEXT;
            ALTER TABLE attachments ADD COLUMN server_revision INTEGER;
            ALTER TABLE attachments ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE attachments ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE attachments ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            ALTER TABLE habits ADD COLUMN deleted_at TEXT;
            ALTER TABLE habits ADD COLUMN server_revision INTEGER;
            ALTER TABLE habits ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE habits ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE habits ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            ALTER TABLE habit_logs ADD COLUMN deleted_at TEXT;
            ALTER TABLE habit_logs ADD COLUMN server_revision INTEGER;
            ALTER TABLE habit_logs ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE habit_logs ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE habit_logs ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            ALTER TABLE settings ADD COLUMN deleted_at TEXT;
            ALTER TABLE settings ADD COLUMN server_revision INTEGER;
            ALTER TABLE settings ADD COLUMN local_revision INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE settings ADD COLUMN last_modified_device_id TEXT;
            ALTER TABLE settings ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'clean';

            CREATE INDEX IF NOT EXISTS idx_sync_operations_status ON sync_operations(status, created_at);
            CREATE INDEX IF NOT EXISTS idx_sync_operations_entity ON sync_operations(entity_type, entity_id);
            CREATE INDEX IF NOT EXISTS idx_sync_conflicts_entity ON sync_conflicts(entity_type, entity_id, resolved_at);
            CREATE INDEX IF NOT EXISTS idx_tasks_sync_status ON tasks(sync_status);
            CREATE INDEX IF NOT EXISTS idx_tasks_deleted_at ON tasks(deleted_at);
            CREATE INDEX IF NOT EXISTS idx_task_reminders_sync_status ON task_reminders(sync_status);
            CREATE INDEX IF NOT EXISTS idx_tags_sync_status ON tags(sync_status);
            CREATE INDEX IF NOT EXISTS idx_attachments_sync_status ON attachments(sync_status);
            CREATE INDEX IF NOT EXISTS idx_habits_sync_status ON habits(sync_status);
            CREATE INDEX IF NOT EXISTS idx_habit_logs_sync_status ON habit_logs(sync_status);
            CREATE INDEX IF NOT EXISTS idx_settings_sync_status ON settings(sync_status);",
        )?;
        conn.pragma_update(None, "user_version", 13)?;
    }

    // v14: 任务多标签关联表(多对多)
    if current_version < 14 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS task_tags (
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (task_id, tag_id)
            );
            CREATE INDEX IF NOT EXISTS idx_task_tags_tag ON task_tags(tag_id);
            INSERT OR IGNORE INTO task_tags (task_id, tag_id)
                SELECT id, tag_id FROM tasks WHERE tag_id IS NOT NULL AND tag_id != '';",
        )?;
        conn.pragma_update(None, "user_version", 14)?;
    }

    // v15: 任务桌面便签(与任务 1:1,记录窗口位置/皮肤;不进 sync 系统)
    if current_version < 15 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS task_notes (
                task_id       TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
                x             INTEGER,
                y             INTEGER,
                width         INTEGER NOT NULL DEFAULT 280,
                height        INTEGER NOT NULL DEFAULT 300,
                always_on_top INTEGER NOT NULL DEFAULT 0,
                style         TEXT NOT NULL DEFAULT 'glass',
                collapsed     INTEGER NOT NULL DEFAULT 0,
                created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                updated_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );",
        )?;
        conn.pragma_update(None, "user_version", 15)?;
    }

    // v16: 任务来源标记(source = 'agent' 表示由 Agent/MCP 创建,其余为 NULL)
    if current_version < 16 {
        conn.execute_batch("ALTER TABLE tasks ADD COLUMN source TEXT;")?;
        conn.pragma_update(None, "user_version", 16)?;
    }

    // v17: AI 模型接入(连接/模型/验证/调用摘要/采纳回执;全部本机数据,不进同步系统,
    // 凭证本体存 Windows 凭据管理器,库内只留 credential_version 参与验证指纹)
    if current_version < 17 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_connections (
                id                  TEXT PRIMARY KEY,
                name                TEXT NOT NULL,
                protocol            TEXT NOT NULL DEFAULT 'openai_chat',
                base_url            TEXT NOT NULL,
                preset_id           TEXT,
                credential_version  INTEGER NOT NULL DEFAULT 0,
                revision            INTEGER NOT NULL DEFAULT 1,
                enabled             INTEGER NOT NULL DEFAULT 1,
                timeout_secs        INTEGER,
                created_at          TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                updated_at          TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );

            CREATE TABLE IF NOT EXISTS ai_models (
                id           TEXT PRIMARY KEY,
                connection_id TEXT NOT NULL REFERENCES ai_connections(id) ON DELETE CASCADE,
                model_id     TEXT NOT NULL,
                display_name TEXT NOT NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                UNIQUE(connection_id, model_id)
            );

            CREATE TABLE IF NOT EXISTS ai_model_verifications (
                id            TEXT PRIMARY KEY,
                model_entry_id TEXT NOT NULL REFERENCES ai_models(id) ON DELETE CASCADE,
                kind          TEXT NOT NULL CHECK(kind IN ('basic','stream','breakdown')),
                status        TEXT NOT NULL CHECK(status IN ('unknown','passed','unsupported','failed','expired')),
                fingerprint   TEXT,
                detail        TEXT,
                verified_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE INDEX IF NOT EXISTS idx_ai_verifications_model ON ai_model_verifications(model_entry_id, kind);

            CREATE TABLE IF NOT EXISTS ai_invocations (
                id                  TEXT PRIMARY KEY,
                purpose             TEXT NOT NULL,
                model_entry_id      TEXT,
                connection_snapshot TEXT NOT NULL,
                status              TEXT NOT NULL CHECK(status IN ('success','failed','cancelled')),
                error_code          TEXT,
                duration_ms         INTEGER,
                usage               TEXT,
                created_at          TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE INDEX IF NOT EXISTS idx_ai_invocations_created ON ai_invocations(created_at);

            CREATE TABLE IF NOT EXISTS ai_apply_receipts (
                operation_id TEXT PRIMARY KEY,
                proposal_id  TEXT NOT NULL,
                task_id      TEXT NOT NULL,
                item_count   INTEGER NOT NULL,
                content_hash TEXT NOT NULL,
                result       TEXT NOT NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE INDEX IF NOT EXISTS idx_ai_apply_receipts_proposal ON ai_apply_receipts(proposal_id);",
        )?;
        conn.pragma_update(None, "user_version", 17)?;
    }

    // v18: AI 今日行动建议(本机计划/行动卡/专用采纳回执;全部本机数据,不进同步系统,
    // 不改 tasks 领域字段;任务引用为逻辑关联,联查实时状态,不阻止任务删除)
    if current_version < 18 {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_my_day_plans (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                local_date    TEXT NOT NULL UNIQUE,
                plan_id       TEXT NOT NULL UNIQUE,
                revision      INTEGER NOT NULL,
                focus_text    TEXT NOT NULL DEFAULT '',
                model_snapshot TEXT NOT NULL DEFAULT '',
                generated_at  TEXT NOT NULL,
                adopted_at    TEXT NOT NULL,
                cleared_at    TEXT
            );

            CREATE TABLE IF NOT EXISTS ai_my_day_actions (
                id                 INTEGER PRIMARY KEY AUTOINCREMENT,
                plan_id            TEXT NOT NULL REFERENCES ai_my_day_plans(plan_id) ON DELETE CASCADE,
                display_order      INTEGER NOT NULL,
                root_task_id       TEXT NOT NULL,
                target_subtask_id  TEXT,
                reason             TEXT NOT NULL,
                next_step          TEXT NOT NULL,
                stop_at            TEXT NOT NULL,
                task_fingerprint   TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_ai_my_day_actions_plan ON ai_my_day_actions(plan_id);

            CREATE TABLE IF NOT EXISTS ai_my_day_apply_receipts (
                operation_id TEXT PRIMARY KEY,
                proposal_id  TEXT NOT NULL UNIQUE,
                target_date  TEXT NOT NULL,
                item_count   INTEGER NOT NULL,
                content_hash TEXT NOT NULL,
                result       TEXT NOT NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );",
        )?;
        conn.pragma_update(None, "user_version", 18)?;
    }

    // v19: 任务进展与日/周回顾(手写进展记录/本机状态事件/历史覆盖/周期回顾/保存回执;
    // 全部本机数据,不进同步系统;任务引用为逻辑关联,不阻止任务删除;
    // 不回填旧完成事件——基线覆盖行记录本机事实历史起点)
    if current_version < 19 {
        let today = Local::now().format("%Y-%m-%d").to_string();
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS task_progress_records (
                id            TEXT PRIMARY KEY,
                task_id       TEXT NOT NULL,
                root_task_id  TEXT NOT NULL,
                root_tag_ids  TEXT NOT NULL DEFAULT '[]',
                record_date   TEXT NOT NULL,
                content       TEXT NOT NULL,
                content_hash  TEXT NOT NULL,
                version       INTEGER NOT NULL DEFAULT 1,
                is_deleted    INTEGER NOT NULL DEFAULT 0,
                deleted_at    TEXT,
                created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                updated_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE INDEX IF NOT EXISTS idx_progress_records_task
                ON task_progress_records(task_id, is_deleted, record_date DESC, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_progress_records_root
                ON task_progress_records(root_task_id, is_deleted, record_date DESC);
            CREATE INDEX IF NOT EXISTS idx_progress_records_date
                ON task_progress_records(record_date, is_deleted);

            CREATE TABLE IF NOT EXISTS task_state_events (
                id             INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id        TEXT NOT NULL,
                root_task_id   TEXT NOT NULL,
                transition     TEXT NOT NULL,
                occurred_at    TEXT NOT NULL,
                occurred_utc   TEXT NOT NULL,
                local_date     TEXT NOT NULL,
                tz_offset      TEXT NOT NULL,
                source         TEXT NOT NULL,
                title_snapshot TEXT NOT NULL,
                root_tag_ids   TEXT NOT NULL DEFAULT '[]'
            );
            CREATE INDEX IF NOT EXISTS idx_state_events_task
                ON task_state_events(task_id, id DESC);
            CREATE INDEX IF NOT EXISTS idx_state_events_date
                ON task_state_events(local_date, root_task_id);

            CREATE TABLE IF NOT EXISTS task_history_coverage (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                kind        TEXT NOT NULL,
                start_date  TEXT NOT NULL,
                end_date    TEXT,
                note        TEXT NOT NULL DEFAULT '',
                created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );

            CREATE TABLE IF NOT EXISTS period_reviews (
                id                    TEXT PRIMARY KEY,
                scope_key             TEXT NOT NULL UNIQUE,
                period_kind           TEXT NOT NULL,
                period_start          TEXT NOT NULL,
                period_end            TEXT NOT NULL,
                tag_ids               TEXT NOT NULL DEFAULT '[]',
                manual_text           TEXT NOT NULL DEFAULT '',
                ai_sections           TEXT,
                ai_model_snapshot     TEXT,
                event_cutoff_at       TEXT,
                prepared_at           TEXT,
                prepared_at_local_date TEXT,
                timezone_offset       TEXT,
                coverage_note         TEXT,
                source_refs           TEXT,
                revision              INTEGER NOT NULL DEFAULT 1,
                is_deleted            INTEGER NOT NULL DEFAULT 0,
                created_at            TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                updated_at            TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );

            CREATE TABLE IF NOT EXISTS progress_save_receipts (
                operation_id TEXT PRIMARY KEY,
                entity_kind  TEXT NOT NULL,
                entity_id    TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                result       TEXT NOT NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );",
        )?;
        // 本机事实基线:升级当日之前没有可靠状态事件,不回填旧完成历史
        conn.execute(
            "INSERT INTO task_history_coverage (kind, start_date, end_date, note)
             VALUES ('baseline', ?1, NULL, '本机状态事件自该日起可用')",
            rusqlite::params![today],
        )?;
        conn.pragma_update(None, "user_version", 19)?;
    }

    // v20: AI 任务收集与整理(AI Intake)专用采纳回执表(本机数据,不进同步系统,不存原始输入与图片)
    if current_version < LATEST_USER_VERSION {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS ai_intake_apply_receipts (
                operation_id TEXT PRIMARY KEY,
                proposal_id  TEXT NOT NULL UNIQUE,
                item_count   INTEGER NOT NULL,
                content_hash TEXT NOT NULL,
                result       TEXT NOT NULL,
                created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );",
        )?;
        conn.pragma_update(None, "user_version", LATEST_USER_VERSION)?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table_count(conn: &Connection, table: &str) -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {}", table), [], |row| {
            row.get(0)
        })
        .unwrap()
    }

    fn column_exists(conn: &Connection, table: &str, column: &str) -> bool {
        let mut stmt = conn
            .prepare(&format!("PRAGMA table_info({})", table))
            .unwrap();
        let columns = stmt
            .query_map([], |row| row.get::<_, String>(1))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        columns.iter().any(|name| name == column)
    }

    fn create_v12_database(conn: &Connection) {
        conn.execute_batch(
            "CREATE TABLE tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                icon TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                parent_tag_id TEXT
            );

            CREATE TABLE tasks (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                is_completed INTEGER NOT NULL DEFAULT 0,
                is_archived INTEGER NOT NULL DEFAULT 0,
                priority INTEGER NOT NULL DEFAULT 0,
                due_date TEXT,
                reminder TEXT,
                tag_id TEXT,
                parent_task_id TEXT,
                sort_order INTEGER NOT NULL DEFAULT 0,
                recurrence TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                my_day_date TEXT,
                reminded INTEGER NOT NULL DEFAULT 0,
                is_suspended INTEGER NOT NULL DEFAULT 0,
                is_abandoned INTEGER NOT NULL DEFAULT 0,
                is_pinned INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE task_reminders (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                offset TEXT NOT NULL,
                reminder_time TEXT NOT NULL,
                reminded INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE attachments (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                original_name TEXT NOT NULL,
                storage_name TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                thumbnail_name TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE habits (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                icon TEXT NOT NULL,
                frequency TEXT NOT NULL,
                target_count INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE habit_logs (
                id TEXT PRIMARY KEY,
                habit_id TEXT NOT NULL,
                log_date TEXT NOT NULL,
                count INTEGER NOT NULL DEFAULT 1,
                note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            INSERT INTO tags (id, name, color, icon, created_at, updated_at)
            VALUES ('tag-1', 'Work', '#7C72F6', 'tag', '2026-07-06 00:00:00', '2026-07-06 00:00:00');
            INSERT INTO tasks (id, title, created_at, updated_at, tag_id)
            VALUES ('task-1', 'Keep me', '2026-07-06 00:00:00', '2026-07-06 00:00:00', 'tag-1');
            INSERT INTO task_reminders (id, task_id, offset, reminder_time, created_at)
            VALUES ('reminder-1', 'task-1', '0m', '2026-07-06 08:00', '2026-07-06 00:00:00');
            INSERT INTO attachments (id, task_id, original_name, storage_name, mime_type, file_size, created_at)
            VALUES ('attachment-1', 'task-1', 'a.txt', 'a.txt', 'text/plain', 1, '2026-07-06 00:00:00');
            INSERT INTO habits (id, name, color, icon, frequency, created_at, updated_at)
            VALUES ('habit-1', 'Read', '#10B981', 'book', 'daily', '2026-07-06 00:00:00', '2026-07-06 00:00:00');
            INSERT INTO habit_logs (id, habit_id, log_date, count, created_at)
            VALUES ('habit-log-1', 'habit-1', '2026-07-06', 1, '2026-07-06 00:00:00');
            INSERT INTO settings (key, value) VALUES ('theme', 'dark');

            PRAGMA user_version = 12;",
        )
        .unwrap();
    }

    #[test]
    fn upgrades_v12_database_to_sync_schema_without_losing_rows() {
        let conn = Connection::open_in_memory().unwrap();
        create_v12_database(&conn);

        run(&conn).unwrap();

        let version: i32 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 20);

        assert_eq!(table_count(&conn, "task_tags"), 1);
        // 迁移:task-1 的 tag-1 已写入关联表
        let linked: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM task_tags WHERE task_id = 'task-1' AND tag_id = 'tag-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(linked, 1);

        assert_eq!(table_count(&conn, "tasks"), 1);
        assert_eq!(table_count(&conn, "task_reminders"), 1);
        assert_eq!(table_count(&conn, "tags"), 1);
        assert_eq!(table_count(&conn, "attachments"), 1);
        assert_eq!(table_count(&conn, "habits"), 1);
        assert_eq!(table_count(&conn, "habit_logs"), 1);
        assert_eq!(table_count(&conn, "settings"), 1);

        assert!(column_exists(&conn, "tasks", "sync_status"));
        assert!(column_exists(&conn, "task_reminders", "deleted_at"));
        assert!(column_exists(&conn, "tags", "local_revision"));
        assert!(column_exists(&conn, "attachments", "server_revision"));
        assert!(column_exists(&conn, "habits", "last_modified_device_id"));
        assert!(column_exists(&conn, "habit_logs", "sync_status"));
        assert!(column_exists(&conn, "settings", "sync_status"));

        assert_eq!(table_count(&conn, "sync_meta"), 0);
        assert_eq!(table_count(&conn, "sync_operations"), 0);
        assert_eq!(table_count(&conn, "sync_conflicts"), 0);

        assert!(column_exists(&conn, "task_notes", "style"));
        assert_eq!(table_count(&conn, "task_notes"), 0);

        assert!(column_exists(&conn, "tasks", "source"));

        // v17: AI 表存在且为空,不影响既有数据
        for table in [
            "ai_connections",
            "ai_models",
            "ai_model_verifications",
            "ai_invocations",
            "ai_apply_receipts",
        ] {
            assert_eq!(table_count(&conn, table), 0, "{} should be empty", table);
        }

        // v18: AI 今日行动建议表存在且为空,不影响既有数据
        for table in [
            "ai_my_day_plans",
            "ai_my_day_actions",
            "ai_my_day_apply_receipts",
        ] {
            assert_eq!(table_count(&conn, table), 0, "{} should be empty", table);
        }

        // v19: 进展/回顾新表存在且为空;覆盖表仅有一条基线行(升级前无可靠事件)
        for table in [
            "task_progress_records",
            "task_state_events",
            "period_reviews",
            "progress_save_receipts",
        ] {
            assert_eq!(table_count(&conn, table), 0, "{} should be empty", table);
        }
        assert_eq!(table_count(&conn, "task_history_coverage"), 1);
        let baseline_kind: String = conn
            .query_row(
                "SELECT kind FROM task_history_coverage LIMIT 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(baseline_kind, "baseline");

        // v20: AI Intake 采纳回执表存在且为空
        assert_eq!(table_count(&conn, "ai_intake_apply_receipts"), 0);
    }

    #[test]
    fn fresh_database_reaches_latest_and_rerun_is_idempotent() {
        let conn = Connection::open_in_memory().unwrap();
        run(&conn).unwrap();
        let version: i32 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 20);

        // 重复迁移不改版本、不报错
        run(&conn).unwrap();
        let version: i32 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 20);
    }
}
