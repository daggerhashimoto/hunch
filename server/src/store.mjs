// Both the local server and the Durable Object use synchronous SQLite.
// Store only the digest of each browser's random HttpOnly guest token.
export function createStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      address TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      auth_type TEXT NOT NULL,
      credential_id TEXT,
      public_key_hex TEXT,
      guest_secret TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tx_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tx_hash TEXT NOT NULL,
      action TEXT NOT NULL,
      user_address TEXT NOT NULL,
      market_id INTEGER,
      summary TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS odds_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      market_id INTEGER NOT NULL,
      yes_pct REAL NOT NULL,
      pot_usdc REAL NOT NULL,
      ts INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS faucet_claims (
      address TEXT PRIMARY KEY,
      amount_stroops TEXT NOT NULL,
      tx_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS odds_market ON odds_snapshots(market_id, id);
    CREATE INDEX IF NOT EXISTS player_credentials ON players(credential_id);
    CREATE TABLE IF NOT EXISTS guest_sessions (
      address TEXT PRIMARY KEY, digest TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pending_actions (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pending_expiry ON pending_actions(expires);
    CREATE TABLE IF NOT EXISTS receipts (
      request_id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS receipt_expiry ON receipts(expires);
    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS limits_expiry ON rate_limits(expires);
    CREATE TABLE IF NOT EXISTS settled_markets (
      id INTEGER PRIMARY KEY, snapshot TEXT NOT NULL
    );
  `);

  function upsertPlayer({
    address,
    displayName,
    authType,
    credentialId = null,
    publicKeyHex = null,
    guestSecret = null,
  }) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      `INSERT INTO players (address, display_name, auth_type, credential_id, public_key_hex, guest_secret, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(address) DO UPDATE SET
         display_name = COALESCE(excluded.display_name, players.display_name),
         auth_type = excluded.auth_type,
         credential_id = COALESCE(excluded.credential_id, players.credential_id),
         public_key_hex = COALESCE(excluded.public_key_hex, players.public_key_hex),
         guest_secret = COALESCE(excluded.guest_secret, players.guest_secret)`,
    ).run(address, displayName, authType, credentialId, publicKeyHex, guestSecret, now);
  }

  function getPlayer(address) {
    return db
      .prepare(
        `SELECT address, display_name, auth_type, credential_id, public_key_hex, guest_secret, created_at
         FROM players WHERE address = ?`,
      )
      .get(address);
  }

  function getPlayerByCredential(credentialId) {
    return db
      .prepare(
        `SELECT address, display_name, auth_type, credential_id, public_key_hex, created_at
         FROM players WHERE credential_id = ?`,
      )
      .get(credentialId);
  }

  function listPlayers() {
    return db
      .prepare(
        `SELECT address, display_name, auth_type, created_at FROM players ORDER BY created_at ASC`,
      )
      .all();
  }

  function recordTx({ txHash, action, userAddress, marketId = null, summary }) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      `INSERT INTO tx_log (tx_hash, action, user_address, market_id, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(txHash, action, userAddress, marketId, summary, now);
  }

  function listRecentTxs(limit = 25) {
    return db
      .prepare(
        `SELECT tx_hash, action, user_address, market_id, summary, created_at
         FROM tx_log ORDER BY id DESC LIMIT ?`,
      )
      .all(limit);
  }

  function recordOddsSnapshot(marketId, yesPct, potUsdc) {
    const now = Math.floor(Date.now() / 1000);
    const last = db
      .prepare(`SELECT yes_pct, ts FROM odds_snapshots WHERE market_id = ? ORDER BY id DESC LIMIT 1`)
      .get(marketId);
    if (last && now - last.ts < 30 && Math.abs(last.yes_pct - yesPct) < 0.05) {
      return;
    }
    db.prepare(`INSERT INTO odds_snapshots (market_id, yes_pct, pot_usdc, ts) VALUES (?, ?, ?, ?)`).run(
      marketId,
      yesPct,
      potUsdc,
      now,
    );
  }

  function getOddsHistory(marketId, limit = 40) {
    return db
      .prepare(
        `SELECT yes_pct, pot_usdc, ts FROM odds_snapshots WHERE market_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(marketId, limit)
      .reverse();
  }

  function hasFaucetClaim(address) {
    return Boolean(db.prepare(`SELECT 1 FROM faucet_claims WHERE address = ?`).get(address));
  }

  function recordFaucetClaim(address, amountStroops, txHash) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      `INSERT OR REPLACE INTO faucet_claims (address, amount_stroops, tx_hash, created_at)
       VALUES (?, ?, ?, ?)`,
    ).run(address, String(amountStroops), txHash, now);
  }

  function rememberSession(address, digest, expires) {
    db.prepare("DELETE FROM guest_sessions WHERE expires < ?").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO guest_sessions VALUES (?, ?, ?)").run(address, digest, expires);
  }

  function checkSession(address, digest) {
    return !!db
      .prepare("SELECT 1 FROM guest_sessions WHERE address = ? AND digest = ? AND expires > ?")
      .get(address, digest, Date.now());
  }

  function forgetSession(digest) {
    db.prepare("DELETE FROM guest_sessions WHERE digest = ?").run(digest);
  }

  function putPending(key, value) {
    db.prepare("DELETE FROM pending_actions WHERE expires < ?").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO pending_actions VALUES (?, ?, ?)").run(
      key,
      JSON.stringify(value),
      Date.now() + 300_000,
    );
  }

  function takePending(key) {
    const row = db
      .prepare("DELETE FROM pending_actions WHERE key = ? RETURNING value, expires")
      .get(key);
    return row?.expires > Date.now() ? JSON.parse(row.value) : null;
  }

  // Only confirmed public results belong here. Never retain signatures,
  // request payloads, session data or pending wallet challenges.
  function saveReceipt(id, { txHash, explorerUrl, result, amountUsdc }) {
    const now = Date.now();
    db.prepare("DELETE FROM receipts WHERE expires <= ?").run(now);
    db.prepare("INSERT INTO receipts VALUES (?, ?, ?)").run(
      id,
      JSON.stringify({ txHash, explorerUrl, result, amountUsdc }),
      now + 3_600_000,
    );
  }

  function getReceipt(id) {
    const row = db
      .prepare("SELECT value FROM receipts WHERE request_id = ? AND expires > ?")
      .get(id, Date.now());
    return row ? JSON.parse(row.value) : null;
  }

  function consume(key, max, ms) {
    const now = Date.now();
    db.prepare("DELETE FROM rate_limits WHERE expires < ?").run(now);
    const row = db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").get(key);
    if (row?.count >= max) return false;
    db.prepare(
      `INSERT INTO rate_limits VALUES (?, 1, ?)
      ON CONFLICT(bucket) DO UPDATE SET count = count + 1`,
    ).run(key, now + ms);
    return true;
  }

  function getSettled() {
    return new Map(
      db
        .prepare("SELECT id, snapshot FROM settled_markets")
        .all()
        .map(({ id, snapshot }) => [id, JSON.parse(snapshot)]),
    );
  }

  function saveSettled(market) {
    db.prepare("INSERT OR REPLACE INTO settled_markets VALUES (?, ?)").run(
      market.id,
      JSON.stringify(market),
    );
  }

  return {
    upsertPlayer,
    getPlayer,
    getPlayerByCredential,
    listPlayers,
    recordTx,
    listRecentTxs,
    recordOddsSnapshot,
    getOddsHistory,
    hasFaucetClaim,
    recordFaucetClaim,
    rememberSession,
    checkSession,
    forgetSession,
    putPending,
    takePending,
    saveReceipt,
    getReceipt,
    consume,
    getSettled,
    saveSettled,
  };
}
