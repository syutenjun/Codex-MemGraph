const broadEntities = new Set([
  'windows', 'macos', 'linux', 'android', 'ios',
  'workspace', 'project', 'repo', 'repository', '工作区', '项目', '仓库',
  'workflow', 'user', 'correction', 'decision', 'experience', '工作流', '用户', '纠正', '决策', '经验',
]);

export function isBroadEntity(entity, workspace = '') {
  const key = entity.trim().toLowerCase();
  return broadEntities.has(key) || key === workspace.toLowerCase().split(/[\\/]/).filter(Boolean).at(-1);
}
