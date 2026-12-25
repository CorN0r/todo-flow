import { invoke } from '@tauri-apps/api/core';
import type { Task, TaskDetail, CreateTaskInput, UpdateTaskInput, ReorderItem, TaskReminder, PendingAlert } from '../types/task';
import type { Tag, TagWithCount, CreateTagInput } from '../types/tag';
import type { Attachment } from '../types/attachment';
import type {
  CreateSyncConflictInput,
  CreateSyncOperationInput,
  SyncConflict,
  SyncEntityStatus,
  SyncEntityType,
  SyncMetaEntry,
  SyncOperation,
  SyncOperationStatus,
} from '../domain/models/sync';
import type { BackupPreview, RecoverCounts, WorkspaceInfo } from '../domain/models/workspace';

// 外部程序直写 DB 时可能把空值写成字符串 "null";读取时统一清洗,避免日期解析抛 Invalid time value
const NULL_LIKE = new Set(['null', 'undefined', 'nan', '']);

function nullLikeToNull(value: string | null | undefined): string | null {
  return typeof value === 'string' && NULL_LIKE.has(value.trim().toLowerCase()) ? null : (value ?? null);
}

function normalizeTask<T extends Task>(task: T): T {
  return {
    ...task,
    due_date: nullLikeToNull(task.due_date),
    reminder: nullLikeToNull(task.reminder),
    recurrence: nullLikeToNull(task.recurrence),
    my_day_date: nullLikeToNull(task.my_day_date),
    source: nullLikeToNull(task.source),
    children: task.children?.map(normalizeTask),
  } as T;
}

// Task commands
export async function createTask(input: CreateTaskInput): Promise<Task> {
  return normalizeTask(await invoke('create_task', { ...input }));
}

export async function getTask(id: string): Promise<TaskDetail> {
  const detail = await invoke<TaskDetail>('get_task', { id });
  return { task: normalizeTask(detail.task), children: detail.children?.map(normalizeTask) ?? [] };
}

export async function updateTask(input: UpdateTaskInput): Promise<Task> {
  return normalizeTask(await invoke('update_task', { ...input }));
}

export async function deleteTask(id: string): Promise<void> {
  return invoke('delete_task', { id });
}

export async function reorderTasks(items: ReorderItem[]): Promise<void> {
  return invoke('reorder_tasks', { items });
}

export async function getTasks(filters?: {
  tag_ids?: string[];
  is_completed?: boolean;
  due_date_from?: string;
  due_date_to?: string;
  search_query?: string;
  parent_task_id?: string;
  my_day_date?: string;
  priority?: number;
  is_suspended?: boolean;
  is_abandoned?: boolean;
  include_children?: boolean;
  include_archived?: boolean;
}): Promise<Task[]> {
  const tasks = await invoke<Task[]>('get_tasks', { ...filters });
  return tasks.map(normalizeTask);
}

export async function duplicateTask(id: string): Promise<Task> {
  return normalizeTask(await invoke('duplicate_task', { id }));
}

export async function addTaskToMyDay(id: string): Promise<Task> {
  return normalizeTask(await invoke('add_task_to_my_day', { id }));
}

export async function removeTaskFromMyDay(id: string): Promise<Task> {
  return normalizeTask(await invoke('remove_task_from_my_day', { id }));
}

// Reminder commands
export async function getTaskReminders(taskId: string): Promise<TaskReminder[]> {
  return invoke('get_task_reminders', { task_id: taskId });
}

export async function createTaskReminder(taskId: string, offset: string, dueDate?: string): Promise<TaskReminder> {
  return invoke('create_task_reminder', { task_id: taskId, offset, due_date: dueDate });
}

export async function deleteTaskReminder(reminderId: string): Promise<void> {
  return invoke('delete_task_reminder', { reminder_id: reminderId });
}

export async function clearTaskReminders(taskId: string): Promise<void> {
  return invoke('clear_task_reminders', { task_id: taskId });
}

// Reminder alert commands (提醒弹窗待处理队列)
export async function getPendingAlerts(): Promise<PendingAlert[]> {
  return invoke('get_pending_alerts');
}

export async function dismissAlert(reminderId: string): Promise<void> {
  return invoke('dismiss_alert', { reminder_id: reminderId });
}

export async function snoozeAlert(reminderId: string, minutes: number): Promise<void> {
  return invoke('snooze_alert', { reminder_id: reminderId, minutes });
}

// Tag commands
export async function createTag(input: CreateTagInput): Promise<Tag> {
  return invoke('create_tag', { ...input });
}

export async function getTags(): Promise<TagWithCount[]> {
  return invoke('get_tags');
}

export async function updateTag(
  id: string,
  input: { name?: string; color?: string; parent_tag_id?: string | null }
): Promise<Tag> {
  return invoke('update_tag', { id, ...input });
}

export async function deleteTag(id: string): Promise<void> {
  return invoke('delete_tag', { id });
}

export async function reorderTags(items: { id: string; sort_order: number }[]): Promise<void> {
  return invoke('reorder_tags', { items });
}

// Attachment commands
export async function uploadAttachment(taskId: string, sourcePath: string): Promise<Attachment> {
  return invoke('upload_attachment', { taskId, sourcePath });
}

export async function uploadLinkAttachment(taskId: string, url: string, title?: string): Promise<Attachment> {
  return invoke('upload_link_attachment', { taskId, url, title });
}

export async function getAttachments(taskId: string): Promise<Attachment[]> {
  return invoke('get_attachments', { taskId });
}

export async function deleteAttachment(id: string): Promise<void> {
  return invoke('delete_attachment', { id });
}

export async function getAttachmentFilePath(attachmentId: string): Promise<string | null> {
  return invoke('get_attachment_file_path', { attachmentId });
}

// Settings commands
export async function getSetting(key: string): Promise<string | null> {
  return invoke('get_setting', { key });
}

export async function setSetting(key: string, value: string): Promise<void> {
  return invoke('set_setting', { key, value });
}

export async function getAllSettings(): Promise<Record<string, string>> {
  return invoke('get_all_settings');
}

export async function backupDatabase(destination: string): Promise<void> {
  return invoke('backup_database', { destination });
}

export async function exportCsv(path: string, content: string): Promise<void> {
  return invoke('export_csv', { path, content });
}

// Workspaces
export async function listWorkspaces(): Promise<WorkspaceInfo[]> {
  return invoke('list_workspaces');
}

export async function createWorkspace(name: string, switchAfter: boolean): Promise<WorkspaceInfo> {
  return invoke('create_workspace', { name, switch_after: switchAfter });
}

export async function addWorkspaceFromFile(source: string, name: string | null, switchAfter: boolean): Promise<WorkspaceInfo> {
  return invoke('add_workspace_from_file', { source, name, switch_after: switchAfter });
}

export async function renameWorkspace(id: string, name: string): Promise<WorkspaceInfo> {
  return invoke('rename_workspace', { id, name });
}

export async function deleteWorkspace(id: string): Promise<string | null> {
  return invoke('delete_workspace', { id });
}

export async function activateWorkspace(id: string): Promise<void> {
  return invoke('activate_workspace', { id });
}

export async function getStartupNotice(): Promise<string | null> {
  return invoke('get_startup_notice');
}

// Backup recovery
export async function inspectBackup(source: string): Promise<BackupPreview> {
  return invoke('inspect_backup', { source });
}

export async function recoverFromBackup(
  source: string,
  taskIds: string[],
  includeReviews: boolean,
): Promise<RecoverCounts> {
  return invoke('recover_from_backup', { source, task_ids: taskIds, include_reviews: includeReviews });
}

export type { DashboardStats } from '../domain/models/settings';

export async function getDashboardStats(): Promise<import('../domain/models/settings').DashboardStats> {
  return invoke('get_dashboard_stats');
}

export async function hideToTray(): Promise<void> {
  return invoke('hide_to_tray');
}

export async function showMainFromWidget(taskId?: string): Promise<void> {
  return invoke('show_main_from_widget', taskId ? { task_id: taskId } : {});
}

export async function showWidgetContextMenu(x: number, y: number): Promise<void> {
  return invoke('show_widget_context_menu', { x, y });
}

export async function setWidgetBounds(
  x: number,
  y: number,
  width: number,
  height: number,
): Promise<void> {
  return invoke('set_widget_bounds', { x, y, width, height });
}

export async function showPomodoroWindow(): Promise<void> {
  return invoke('show_pomodoro_window');
}

export async function hidePomodoroWindow(): Promise<void> {
  return invoke('hide_pomodoro_window');
}

export async function enterPomodoroFullscreen(): Promise<void> {
  return invoke('enter_pomodoro_fullscreen');
}

export async function exitPomodoroFullscreen(): Promise<void> {
  return invoke('exit_pomodoro_fullscreen');
}

// Task note commands (桌面便签)
import type { NoteStyle, TaskNote } from '../types/note';

export async function openTaskNote(taskId: string): Promise<void> {
  return invoke('open_task_note', { task_id: taskId });
}

export async function closeTaskNote(taskId: string): Promise<void> {
  return invoke('close_task_note', { task_id: taskId });
}

export async function getTaskNote(taskId: string): Promise<TaskNote | null> {
  return invoke('get_task_note', { task_id: taskId });
}

export async function getAllTaskNotes(): Promise<TaskNote[]> {
  return invoke('get_all_task_notes');
}

export async function setNoteAlwaysOnTop(taskId: string, on: boolean): Promise<void> {
  return invoke('set_note_always_on_top', { task_id: taskId, on });
}

export async function setNoteStyle(taskId: string, style: NoteStyle): Promise<void> {
  return invoke('set_note_style', { task_id: taskId, style });
}

export async function setNoteCollapsed(taskId: string, collapsed: boolean): Promise<void> {
  return invoke('set_note_collapsed', { task_id: taskId, collapsed });
}

// Habit commands
import type { Habit, HabitWithStats, HabitLog, CreateHabitInput, UpdateHabitInput, ReorderHabitsItem } from '../types/habit';

export async function createHabit(input: CreateHabitInput): Promise<Habit> {
  return invoke('create_habit', { req: input });
}

export async function getHabits(): Promise<HabitWithStats[]> {
  return invoke('get_habits');
}

export async function updateHabit(id: string, input: UpdateHabitInput): Promise<Habit> {
  return invoke('update_habit', { id, req: input });
}

export async function deleteHabit(id: string): Promise<void> {
  return invoke('delete_habit', { id });
}

export async function reorderHabits(items: ReorderHabitsItem[]): Promise<void> {
  return invoke('reorder_habits', { items });
}

export async function toggleHabitLog(habitId: string, date?: string): Promise<HabitLog> {
  return invoke('toggle_habit_log', { habit_id: habitId, date });
}

// Sync metadata and operation commands
export async function getSyncMeta(key: string): Promise<string | null> {
  return invoke('get_sync_meta', { key });
}

export async function setSyncMeta(key: string, value: string): Promise<void> {
  return invoke('set_sync_meta', { key, value });
}

export async function listSyncMeta(): Promise<SyncMetaEntry[]> {
  return invoke('list_sync_meta');
}

export async function recordSyncOperation(input: CreateSyncOperationInput): Promise<SyncOperation> {
  return invoke('record_sync_operation', { req: input });
}

export async function listSyncOperations(status?: SyncOperationStatus): Promise<SyncOperation[]> {
  return invoke('list_sync_operations', { status });
}

export async function markSyncOperationStatus(
  opId: string,
  status: SyncOperationStatus,
  lastError?: string | null,
): Promise<SyncOperation> {
  return invoke('mark_sync_operation_status', { op_id: opId, status, last_error: lastError });
}

export async function incrementSyncOperationRetry(opId: string, lastError: string): Promise<SyncOperation> {
  return invoke('increment_sync_operation_retry', { op_id: opId, last_error: lastError });
}

export async function saveSyncConflict(input: CreateSyncConflictInput): Promise<SyncConflict> {
  return invoke('save_sync_conflict', { req: input });
}

export async function listSyncConflicts(entityType?: SyncEntityType, entityId?: string): Promise<SyncConflict[]> {
  return invoke('list_sync_conflicts', { entity_type: entityType, entity_id: entityId });
}

export async function resolveSyncConflict(id: string): Promise<SyncConflict> {
  return invoke('resolve_sync_conflict', { id });
}

export async function deriveSyncStatus(entityType: SyncEntityType, entityId: string): Promise<SyncEntityStatus> {
  return invoke('derive_sync_status', { entity_type: entityType, entity_id: entityId });
}

// AI 模型接入命令
import type {
  AiConnectionInfo,
  AiInvocationSummary,
  AiModelInfo,
  AiVerification,
  AiVerificationKind,
  ApplyBreakdownResult,
  BreakdownProposal,
  CreateConnectionInput,
  ProviderPreset,
  UpdateConnectionInput,
} from '../domain/models/ai';

export async function aiGetPresets(): Promise<ProviderPreset[]> {
  return invoke('ai_get_presets');
}

export async function aiListConnections(): Promise<AiConnectionInfo[]> {
  return invoke('ai_list_connections');
}

export async function aiCreateConnection(input: CreateConnectionInput): Promise<AiConnectionInfo> {
  return invoke('ai_create_connection', {
    name: input.name,
    protocol: input.protocol,
    base_url: input.base_url,
    preset_id: input.preset_id ?? null,
    timeout_secs: input.timeout_secs ?? null,
    api_key: input.api_key,
  });
}

export async function aiUpdateConnection(input: UpdateConnectionInput): Promise<AiConnectionInfo> {
  return invoke('ai_update_connection', {
    id: input.id,
    name: input.name ?? null,
    base_url: input.base_url ?? null,
    api_key: input.api_key ?? null,
  });
}

export async function aiDeleteConnection(id: string): Promise<void> {
  return invoke('ai_delete_connection', { id });
}

export async function aiSetConnectionEnabled(id: string, enabled: boolean): Promise<void> {
  return invoke('ai_set_connection_enabled', { id, enabled });
}

export async function aiSetConnectionTimeout(id: string, timeoutSecs: number | null): Promise<void> {
  return invoke('ai_set_connection_timeout', { id, timeout_secs: timeoutSecs });
}

export async function aiListModels(): Promise<AiModelInfo[]> {
  return invoke('ai_list_models');
}

export async function aiCreateModel(
  connectionId: string,
  modelId: string,
  displayName?: string,
): Promise<AiModelInfo> {
  return invoke('ai_create_model', {
    connection_id: connectionId,
    model_id: modelId,
    display_name: displayName ?? null,
  });
}

export async function aiUpdateModel(id: string, modelId?: string, displayName?: string): Promise<AiModelInfo> {
  return invoke('ai_update_model', {
    id,
    model_id: modelId ?? null,
    display_name: displayName ?? null,
  });
}

export async function aiDeleteModel(id: string): Promise<void> {
  return invoke('ai_delete_model', { id });
}

export async function aiGetDefaultModel(): Promise<string | null> {
  return invoke('ai_get_default_model');
}

export async function aiSetDefaultModel(modelEntryId: string | null): Promise<void> {
  return invoke('ai_set_default_model', { model_entry_id: modelEntryId });
}

export async function aiCredentialExists(connectionId: string): Promise<boolean> {
  return invoke('ai_credential_exists', { connection_id: connectionId });
}

export async function aiFetchModels(connectionId: string): Promise<string[]> {
  return invoke('ai_fetch_models', { connection_id: connectionId });
}

export async function aiVerifyModel(modelEntryId: string, kind: AiVerificationKind): Promise<AiVerification> {
  return invoke('ai_verify_model', { model_entry_id: modelEntryId, kind });
}

export async function aiCancelRequest(requestId: string): Promise<void> {
  return invoke('ai_cancel_request', { request_id: requestId });
}

export async function aiGenerateBreakdown(taskId: string, userNote?: string, requestId?: string): Promise<BreakdownProposal> {
  return invoke('ai_generate_breakdown', { task_id: taskId, user_note: userNote ?? null, request_id: requestId ?? null });
}

export async function aiApplyBreakdown(
  proposalId: string,
  operationId: string,
  items: { title: string; instructions: string }[],
): Promise<ApplyBreakdownResult> {
  return invoke('ai_apply_breakdown', {
    proposal_id: proposalId,
    operation_id: operationId,
    items,
  });
}

export async function aiGenerateIntake(
  input: import('../domain/models/ai').GenerateIntakeInput,
): Promise<import('../domain/models/ai').IntakeProposal> {
  return invoke('ai_generate_intake', {
    raw_text: input.rawText ?? null,
    documents: input.documents ?? null,
    images: input.images ?? null,
    user_note: input.userNote ?? null,
    model_entry_id: input.modelEntryId ?? null,
    request_id: input.requestId ?? null,
  });
}

export async function aiApplyIntake(
  proposalId: string,
  operationId: string,
  tasks: import('../domain/models/ai').IntakeTaskItem[],
): Promise<import('../domain/models/ai').ApplyIntakeResult> {
  return invoke('ai_apply_intake', {
    proposal_id: proposalId,
    operation_id: operationId,
    tasks,
  });
}

export async function aiListInvocations(limit?: number): Promise<AiInvocationSummary[]> {
  return invoke('ai_list_invocations', { limit: limit ?? null });
}

export async function aiClearInvocations(): Promise<void> {
  return invoke('ai_clear_invocations');
}

export async function aiPolishDescription(
  taskId: string,
  requestId: string,
  note?: string,
): Promise<import('../domain/models/ai').PolishProposal> {
  return invoke('ai_polish_description', { task_id: taskId, note: note ?? null, request_id: requestId });
}

export async function aiPrepareMyDayContext(input: {
  tagIds?: string[];
  manualTaskIds?: string[];
  subtaskPicks?: import('../domain/models/ai').MyDaySubtaskPickInput[];
}): Promise<import('../domain/models/ai').MyDayContextPreview> {
  return invoke('ai_prepare_my_day_context', {
    tag_ids: input.tagIds ?? null,
    manual_task_ids: input.manualTaskIds ?? null,
    subtask_picks: input.subtaskPicks ?? null,
  });
}

export async function aiGenerateMyDayPlan(input: {
  contextId: string;
  focusNote?: string;
  mandatoryTaskIds?: string[];
  excludedTaskIds?: string[];
  targetCount?: number;
  requestId?: string;
}): Promise<import('../domain/models/ai').MyDayPlanProposal> {
  return invoke('ai_generate_my_day_plan', {
    context_id: input.contextId,
    focus_note: input.focusNote ?? null,
    mandatory_task_ids: input.mandatoryTaskIds ?? null,
    excluded_task_ids: input.excludedTaskIds ?? null,
    target_count: input.targetCount ?? null,
    request_id: input.requestId ?? null,
  });
}

export async function aiApplyMyDayPlan(input: {
  proposalId: string;
  operationId: string;
  actions: import('../domain/models/ai').MyDayActionInput[];
  expectedRevision: number;
}): Promise<import('../domain/models/ai').ApplyMyDayPlanResult> {
  return invoke('ai_apply_my_day_plan', {
    proposal_id: input.proposalId,
    operation_id: input.operationId,
    actions: input.actions,
    expected_revision: input.expectedRevision,
  });
}

export async function aiGetMyDayPlan(date: string): Promise<import('../domain/models/ai').MyDayPlanView | null> {
  return invoke('ai_get_my_day_plan', { date });
}

export async function aiClearMyDayPlan(date: string, expectedRevision: number): Promise<number> {
  return invoke('ai_clear_my_day_plan', { date, expected_revision: expectedRevision });
}

// ---------- 进展记录 / 状态历史 / 日周回顾(本机数据) ----------
import type {
  CoverageInfo, PreparedReviewContext, ProgressOverview, ProgressPage,
  ProgressRecordResult, ReviewContextStatus, ReviewFacts, ReviewProposal,
  SaveReviewResult, SavedReview, StateEventPage, ReviewSections,
} from '../types/progress';

export async function progressCreateRecord(taskId: string, content: string, recordDate: string, operationId?: string): Promise<ProgressRecordResult> {
  return invoke('progress_create_record', { task_id: taskId, content, record_date: recordDate, operation_id: operationId ?? null });
}

export async function progressUpdateRecord(recordId: string, content: string, recordDate: string, expectedVersion: number, operationId?: string): Promise<ProgressRecordResult> {
  return invoke('progress_update_record', { record_id: recordId, content, record_date: recordDate, expected_version: expectedVersion, operation_id: operationId ?? null });
}

export async function progressDeleteRecord(recordId: string, expectedVersion: number): Promise<void> {
  return invoke('progress_delete_record', { record_id: recordId, expected_version: expectedVersion });
}

export async function progressListRecords(taskId: string, includeChildren: boolean, page: number, pageSize: number): Promise<ProgressPage> {
  return invoke('progress_list_records', { task_id: taskId, include_children: includeChildren, page, page_size: pageSize });
}

export async function progressListEvents(taskId: string, includeChildren: boolean, page: number, pageSize: number): Promise<StateEventPage> {
  return invoke('progress_list_events', { task_id: taskId, include_children: includeChildren, page, page_size: pageSize });
}

export async function progressGetOverview(taskId: string): Promise<ProgressOverview> {
  return invoke('progress_get_overview', { task_id: taskId });
}

export async function getHistoryRetention(): Promise<boolean> {
  return invoke('get_history_retention');
}

export async function setHistoryRetention(enabled: boolean): Promise<void> {
  return invoke('set_history_retention', { enabled });
}

export async function clearStateEventsRange(startDate: string, endDate: string): Promise<number> {
  return invoke('clear_state_events_range', { start_date: startDate, end_date: endDate });
}

export async function getHistoryCoverage(): Promise<CoverageInfo> {
  return invoke('get_history_coverage');
}

export async function getReviewFacts(periodKind: 'day' | 'week', startDate: string, tagIds: string[]): Promise<ReviewFacts> {
  return invoke('get_review_facts', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds });
}

export async function reviewListMaterial(periodKind: 'day' | 'week', startDate: string, tagIds: string[], materialKind: 'records' | 'events', page: number, pageSize: number): Promise<ProgressPage | StateEventPage> {
  return invoke('review_list_material', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds, material_kind: materialKind, page, page_size: pageSize });
}

export async function getSavedReview(periodKind: 'day' | 'week', startDate: string, tagIds: string[]): Promise<SavedReview | null> {
  return invoke('get_saved_review', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds });
}

export async function saveReview(input: {
  period_kind: 'day' | 'week';
  start_date: string;
  tag_ids: string[];
  manual_text?: string;
  ai?: {
    sections: ReviewSections;
    model_snapshot: string;
    event_cutoff_at: string;
    prepared_at: string;
    prepared_at_local_date: string;
    timezone_offset: string;
    coverage_note: string;
    source_refs: unknown;
  } | null;
  expected_revision: number;
  operation_id?: string;
}): Promise<SaveReviewResult> {
  return invoke('save_review', input);
}

export async function deleteReview(periodKind: 'day' | 'week', startDate: string, tagIds: string[]): Promise<void> {
  return invoke('delete_review', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds });
}

export async function aiPrepareReviewContext(periodKind: 'day' | 'week', startDate: string, tagIds: string[], note?: string): Promise<PreparedReviewContext> {
  return invoke('ai_prepare_review_context', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds, note: note ?? null });
}

export async function aiGetReviewContextStatus(periodKind: 'day' | 'week', startDate: string, tagIds: string[]): Promise<ReviewContextStatus> {
  return invoke('ai_get_review_context_status', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds });
}

export async function aiGenerateReview(periodKind: 'day' | 'week', startDate: string, tagIds: string[], requestId?: string): Promise<ReviewProposal> {
  return invoke('ai_generate_review', { period_kind: periodKind, start_date: startDate, tag_ids: tagIds, request_id: requestId ?? null });
}
