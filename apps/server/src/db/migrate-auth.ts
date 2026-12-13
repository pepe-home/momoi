/**
 * 认证换装 V1 数据迁移（幂等）。
 *
 * 背景：momoi 原先把可变 username 当身份主键；换装 homura auth 后：
 *   - users 增加稳定 id（UUID），业务表 user_id 全部改关联 id；
 *   - username 仅用于登录/展示；
 *   - 旧 user_oidc_bindings 迁移到 homura 的 oidc_identity_links；
 *   - 旧 PIN 的密码化是登录时懒迁移（无需 plaintext，启动期做不了）。
 *
 * 迁移必须在事务里执行；任一步失败回滚并拒绝启动。
 * 所有 UPDATE 都带 EXISTS 条件，重复执行是 no-op。
 */
import { randomUUID } from 'node:crypto'

export interface AuthMigrationAdapter {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>
  exec(sql: string, params?: unknown[]): Promise<void>
  transaction<T>(fn: () => Promise<T>): Promise<T>
}

const TABLES_WITH_USER_ID = [
  'conversations',
  'user_oidc_bindings',
  'wechat_bindings',
  'qq_bindings',
  'user_agent_memories',
  'usage_ledger',
  'workspaces',
] as const

export async function migrateAuthV1(
  adapter: AuthMigrationAdapter,
  dialect: 'sqlite' | 'pg',
): Promise<void> {
  await adapter.transaction(async () => {
    // 1) users.id 列（新库 DDL 已有；旧库补列）
    if (dialect === 'sqlite') {
      try {
        await adapter.exec('ALTER TABLE users ADD COLUMN id TEXT')
      } catch {
        // 列已存在
      }
    } else {
      await adapter.exec('ALTER TABLE users ADD COLUMN IF NOT EXISTS id TEXT')
    }

    // 2) 回填稳定 id（TS 侧 randomUUID，双方言一致）
    const missing = await adapter.query<{ username: string }>(
      "SELECT username FROM users WHERE id IS NULL OR id = ''",
    )
    const updateSql =
      dialect === 'sqlite'
        ? 'UPDATE users SET id = ? WHERE username = ?'
        : 'UPDATE users SET id = $1 WHERE username = $2'
    for (const row of missing) {
      await adapter.exec(updateSql, [randomUUID(), row.username])
    }
    const stillMissing = await adapter.query<{ n: number }>(
      "SELECT COUNT(*) AS n FROM users WHERE id IS NULL OR id = ''",
    )
    if (Number(stillMissing[0]?.n ?? 0) > 0) {
      throw new Error('[db] auth migration: users.id backfill incomplete')
    }

    // 3) 唯一索引（DDL 可能已建；IF NOT EXISTS 幂等）
    await adapter.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_id_uidx ON users(id)')

    // 4) 业务表 user_id：username → 稳定 id（命中现有 username 才更新）
    for (const table of TABLES_WITH_USER_ID) {
      await adapter.exec(
        `UPDATE ${table} SET user_id = (SELECT id FROM users WHERE username = ${table}.user_id)
         WHERE EXISTS (SELECT 1 FROM users WHERE username = ${table}.user_id)`,
      )
    }

    // 5) 历史 rename 孤儿恢复（旧代码未级联 usage_ledger/workspaces）
    await adapter.exec(
      `UPDATE usage_ledger SET user_id = (SELECT c.user_id FROM conversations c WHERE c.id = usage_ledger.conversation_id)
       WHERE conversation_id <> '' AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = usage_ledger.conversation_id)`,
    )
    await adapter.exec(
      `UPDATE workspaces SET user_id = (SELECT c.user_id FROM conversations c WHERE c.workspace_id = workspaces.id LIMIT 1)
       WHERE EXISTS (SELECT 1 FROM conversations c WHERE c.workspace_id = workspaces.id)`,
    )
    const orphanMemories = await adapter.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM user_agent_memories
       WHERE user_id NOT IN (SELECT id FROM users) AND user_id NOT IN (SELECT username FROM users)`,
    )
    const orphanCount = Number(orphanMemories[0]?.n ?? 0)
    if (orphanCount > 0) {
      console.warn(
        `[db] auth migration: ${orphanCount} user_agent_memories rows have no resolvable owner (left untouched)`,
      )
    }

    // 6) 旧 OIDC 绑定 → homura oidc_identity_links（旧表保留作回滚）
    //    旧表 created_at 是秒，homura link 表是毫秒。
    const conflictClause =
      dialect === 'sqlite' ? 'INSERT OR IGNORE' : 'INSERT'
    const onConflict =
      dialect === 'sqlite' ? '' : ' ON CONFLICT (provider, provider_sub) DO NOTHING'
    await adapter.exec(
      `${conflictClause} INTO oidc_identity_links (id, user_id, provider, provider_sub, raw_profile, created_at)
       SELECT b.id, COALESCE(u.id, b.user_id), b.provider_id, b.provider_user_id, NULL, b.created_at * 1000
       FROM user_oidc_bindings b
       LEFT JOIN users u ON u.username = b.user_id
       WHERE b.user_id <> ''${onConflict}`,
    )
  })
  console.log('[db] auth migration v1 ready (stable user id + auth tables)')
}
