/**
 * 认证换装 V1 迁移测试 —— 旧库（username 关联）→ 稳定 user id。
 *
 * 用 node:sqlite 直接建一台「旧 schema + 旧数据」的临时库，再跑 initSqlite，
 * 断言：users.id 回填、业务表 user_id 改写、历史 rename 孤儿恢复、
 * 旧 OIDC 绑定迁移到 oidc_identity_links（秒→毫秒）、二次执行幂等。
 */
import { afterAll, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rmSync } from 'node:fs'

const dbPath = join(tmpdir(), `momoi_auth_migration_${Date.now()}_${Math.random().toString(36).slice(2)}.db`)

function createOldDb() {
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE users (
      username TEXT PRIMARY KEY,
      pin_hash TEXT NOT NULL DEFAULT '',
      first_login_at INTEGER NOT NULL,
      last_login_at INTEGER NOT NULL,
      last_active_at INTEGER,
      banned INTEGER NOT NULL DEFAULT 0,
      weekly_quota_mtok INTEGER
    );
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      agent_id TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'direct',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      last_read_at INTEGER,
      workspace_id TEXT,
      stats TEXT
    );
    CREATE TABLE user_oidc_bindings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(provider_id, provider_user_id)
    );
    CREATE TABLE wechat_bindings (
      user_id TEXT PRIMARY KEY,
      bot_token TEXT NOT NULL DEFAULT '',
      wechat_user_id TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      pending_conversation_id TEXT NOT NULL DEFAULT '',
      updates_buf TEXT NOT NULL DEFAULT '',
      session_expired INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE qq_bindings (
      user_id TEXT NOT NULL DEFAULT '',
      agent_id TEXT NOT NULL DEFAULT '',
      app_id TEXT NOT NULL DEFAULT '',
      app_secret TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'connected',
      error TEXT NOT NULL DEFAULT '',
      group_enabled INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, agent_id)
    );
    CREATE TABLE user_agent_memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'agent',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE workspaces (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE usage_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL DEFAULT '',
      tokens INTEGER NOT NULL,
      estimated INTEGER NOT NULL DEFAULT 0,
      week_start INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    INSERT INTO users (username, pin_hash, first_login_at, last_login_at, banned) VALUES
      ('alice', 'salt:hash', 1700000000, 1700000000, 0),
      ('bob', '', 1700000000, 1700000000, 0);
    INSERT INTO conversations (id, user_id, created_at, updated_at, workspace_id) VALUES
      ('conv-alice', 'alice', 1700000000, 1700000000, NULL),
      ('conv-bob', 'bob', 1700000000, 1700000000, 'ws-bob');
    INSERT INTO user_oidc_bindings (id, user_id, provider_id, provider_user_id, created_at) VALUES
      ('bind-1', 'alice', 'github', 'gh-1', 1700000000);
    INSERT INTO wechat_bindings (user_id, created_at) VALUES ('alice', 1);
    INSERT INTO qq_bindings (user_id, agent_id, created_at, updated_at) VALUES ('alice', 'agent-1', 1, 1);
    INSERT INTO user_agent_memories (id, user_id, agent_id, content, created_at) VALUES
      ('mem-1', 'alice', 'agent-1', 'hello', 1),
      ('mem-orphan', 'bobby', 'agent-1', 'old rename orphan', 1);
    -- bob 改名前叫 bobby：conversation 已级联成 bob，但 usage/workspace 仍是 bobby
    INSERT INTO workspaces (id, user_id, name, created_at, updated_at) VALUES ('ws-bob', 'bobby', 'bob ws', 1, 1);
    INSERT INTO usage_ledger (user_id, conversation_id, tokens, week_start, created_at) VALUES
      ('bobby', 'conv-bob', 100, 1, 1),
      ('alice', 'conv-alice', 200, 1, 1);
  `)
  db.close()
}

afterAll(() => {
  try { rmSync(dbPath, { force: true }) } catch { /* Windows 句柄锁 */ }
})

describe('auth migration v1', () => {
  it('回填稳定 id、改写业务表、恢复孤儿、迁移 OIDC 绑定，且二次执行幂等', async () => {
    createOldDb()
    const { initSqlite } = await import('../src/db/sqlite.js')
    const { db, schema } = await initSqlite(dbPath)
    const { users, conversations, workspaces, usageLedger, oidcIdentityLinks, wechatBindings, qqBindings, userAgentMemories } = schema as any
    const { eq } = await import('drizzle-orm')

    const alice = await db.select().from(users).where(eq(users.username, 'alice')).get()
    const bob = await db.select().from(users).where(eq(users.username, 'bob')).get()
    expect(alice.id).toBeTruthy()
    expect(bob.id).toBeTruthy()
    expect(alice.id).not.toBe(bob.id)

    // 普通 username → id 改写
    expect((await db.select().from(conversations).where(eq(conversations.id, 'conv-alice')).get()).user_id).toBe(alice.id)
    expect((await db.select().from(wechatBindings).where(eq(wechatBindings.user_id, alice.id)).get())).toBeTruthy()
    expect((await db.select().from(qqBindings).where(eq(qqBindings.user_id, alice.id)).get())).toBeTruthy()
    expect((await db.select().from(userAgentMemories).where(eq(userAgentMemories.id, 'mem-1')).get()).user_id).toBe(alice.id)

    // 历史 rename 孤儿：usage_ledger/workspaces 经 conversation 关联回填
    const usage = await db.select().from(usageLedger).where(eq(usageLedger.conversation_id, 'conv-bob')).get()
    expect(usage.user_id).toBe(bob.id)
    const ws = await db.select().from(workspaces).where(eq(workspaces.id, 'ws-bob')).get()
    expect(ws.user_id).toBe(bob.id)
    // 无关联键的 memories 只能保持原样
    expect((await db.select().from(userAgentMemories).where(eq(userAgentMemories.id, 'mem-orphan')).get()).user_id).toBe('bobby')

    // 旧 OIDC 绑定迁移（秒 → 毫秒）
    const link = await db.select().from(oidcIdentityLinks).where(eq(oidcIdentityLinks.providerSub, 'gh-1')).get()
    expect(link.userId).toBe(alice.id)
    expect(link.provider).toBe('github')
    expect(Number(link.createdAt)).toBe(1700000000000)

    // 二次执行幂等
    db.$client.close()
    const second = await initSqlite(dbPath)
    const secondUsers = (second.schema as any).users
    const alice2 = await second.db.select().from(secondUsers).where(eq(secondUsers.username, 'alice')).get()
    expect(alice2.id).toBe(alice.id)
    const secondLinks = (second.schema as any).oidcIdentityLinks
    expect(await second.db.select().from(secondLinks).all()).toHaveLength(1)
    second.db.$client.close()
  })
})
