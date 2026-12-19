-- QJchat Route-1 Offline Cloud Fallback Schema for Cloudflare D1
-- Run once inside E:\我的网站\offlineAI:
--   npx wrangler d1 execute qjchat-offline-db --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS offline_chats (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  chat_json TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  folder_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  synced INTEGER NOT NULL DEFAULT 0,
  remote_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_offline_chats_updated
  ON offline_chats (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_offline_chats_synced
  ON offline_chats (synced, updated_at ASC);

CREATE TABLE IF NOT EXISTS kv_snapshots (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
