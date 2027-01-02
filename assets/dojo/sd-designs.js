/* More system design problems, picked because candidates report them often (Hello Interview community and Interview Prep DB)
   and the dojo had no problem page for them yet. Written in our own words. Same shape as PROB_SD_1 in index.html:
   [id, title, difficulty E/M/H, topics, prompt, requirements (| separated), scale, rubric [[label, regex]], model answer] */
const PROB_SD_3=[
['online-auction','Online auction (eBay bidding)','M','Contention · Real-time updates · Scheduling',
'Design an online auction site where sellers list items with an end time and buyers place bids; the highest bid when the auction closes wins.',
'Sellers create auctions with a start price and end time|Buyers place bids that must beat the current highest bid|Everyone watching sees the new highest bid within a second or two|The auction closes exactly at its end time and the winner is charged|Show a bidder\'s history and the auctions they are winning',
'10M active auctions · 100k bids/s at peak, mostly on a few hot items in their last minute · 1M watchers on the hottest auction',
[['Estimate bids per second and hot items','per second|qps|rps|hot|peak'],['Bid must beat the current max atomically','conditional|compare.?and.?swap|cas\\b|optimistic|for update|atomic|version'],['Record every bid (append-only log)','append|bid history|bids table|event log|ledger'],['Push updates to watchers','websocket|sse|server.?sent|long.?poll|push|pub.?sub'],['Close auctions on time with a scheduler','schedul|timer|delay queue|cron|end time|close'],['Handle last-second sniping / extensions','snip|extend|anti.?snip|soft close|last.?second'],['Idempotent bid submission','idempoten|dedup|request.?id|retry'],['Charge the winner reliably','payment|charge|saga|outbox|settle']],
`## Requirements
- Create auction, place bid, watch live price, close on time, pay the winner. Strong correctness on "who is the highest bidder"; seconds of delay are fine for watchers.
- Out of scope: search ranking, reviews, shipping.
## Estimates
- 100k bids/s overall, but the real problem is skew: one hot auction may get thousands of bids per second in its last minute.
- 1M watchers on one auction means fan-out, not storage, is the hard part.
## API
- POST /auctions {item, startPrice, endsAt} → {auctionId}
- POST /auctions/{id}/bids {amount, idempotencyKey} → 201 {accepted, currentMax} or 409 {currentMax}
- GET /auctions/{id} → {currentMax, leader, endsAt, bidCount}
- WS /auctions/{id}/live → stream of {currentMax, leader, endsAt}
## Data model
- auctions(id PK, sellerId, startPrice, currentMax, leaderId, endsAt, status, version)
- bids(auctionId, bidId, bidderId, amount, createdAt) append-only, partitioned by auctionId
## High-level design
- API → Bid service → database (auction row is the source of truth for currentMax).
- Accepting a bid is one conditional write: UPDATE auctions SET currentMax = :amt, leaderId = :u, version = version + 1 WHERE id = :id AND status = 'OPEN' AND currentMax < :amt AND endsAt > now(). 1 row = accepted, 0 rows = outbid or closed.
- Every accepted bid is appended to bids and published as an event (outbox → Kafka).
- Live service subscribes to events (Redis pub/sub or Kafka) and pushes to watchers over WebSockets; clients reconnect and re-read GET on gaps.
## Deep dives
- **Hot auction:** a single row taking thousands of writes per second. Options: keep the hot auction's state in Redis with a Lua script doing the compare-and-set, write-behind to the database; or route all bids for one auction to one partition of a queue so a single consumer serialises them (simple, ordered, a few ms of delay).
- **Closing:** a delay queue or timer wheel fires at endsAt; the closer flips status to CLOSED with a conditional update so late bids fail. Use the database clock, not client clocks.
- **Sniping:** optional soft close: a bid in the last 2 minutes extends endsAt by 2 minutes, which the same conditional update can do.
- **Payment:** the close event starts a saga: authorise the winner's payment method; if it fails, offer to the next highest bidder or relist.
- **Fan-out to 1M watchers:** coalesce updates (send at most every 200 ms), shard WebSocket servers, and let the CDN serve the static page.
## Trade-offs
- Database CAS is simplest and correct; Redis or a per-auction queue buys throughput on hot items at the cost of another system to keep in sync.
- Pushing every bid vs coalescing: coalescing loses nothing important (only the latest max matters) and cuts fan-out by 10× or more.`],

['driver-heatmap','Driver heatmap (live supply and demand map)','M','Geo indexing · Stream processing · Time windows',
'Design a system that shows operations teams and drivers a live heatmap of where ride demand and driver supply are, updated every few seconds.',
'Ingest driver locations every few seconds and ride requests as they happen|Aggregate counts per map cell over the last few minutes|Serve a heatmap for any visible map area and zoom level|Keep a short history to compare with the same time last week',
'5M drivers sending a location every 4 s ≈ 1.25M events/s · 50k ride requests/s at peak · heatmap fresh within 10 s',
[['Estimate event rate','per second|events/s|qps|1\\.25|million'],['Split the map into cells (geohash / H3 / S2)','geohash|h3|s2\\b|hexagon|grid cell|quadtree|tile'],['Stream processing with time windows','flink|kafka streams|spark|stream|window|tumbling|sliding'],['Partition the stream by cell or region','partition|shard|key by|region'],['Store recent aggregates for fast reads','redis|cassandra|time.?series|druid|pinot|in.?memory'],['Handle zoom levels by rolling up cells','zoom|roll.?up|parent cell|resolution|hierarch'],['Late and duplicate events','late|watermark|out of order|dedup|event time'],['Push or poll updates to clients','poll|websocket|push|refresh|cdn|cache']],
`## Requirements
- Live counts of available drivers and open requests per area, refreshed within about 10 s; a supply/demand ratio per cell drives surge pricing too.
- Approximate is fine: this is a picture, not billing.
## Estimates
- 5M drivers × 1 ping / 4 s ≈ 1.25M events/s, about 100 bytes each ≈ 125 MB/s in.
- The earth at H3 resolution 8 is millions of cells, but only cells in active cities matter (a few hundred thousand).
## API
- GET /heatmap?bbox=…&zoom=…&metric=supply|demand|ratio → [{cellId, value}]
- Optional WS channel per city for pushed updates.
## Data model
- Cell aggregate: (cityId, cellId, windowStart) → {drivers, requests, ratio}
- Keep the latest window in Redis (hash per city); write minute rollups to a time-series store (Druid, Pinot, Cassandra) for history.
## High-level design
- Driver app → location gateway → Kafka topic partitioned by city (or coarse cell).
- Stream job (Flink): map each point to an H3 cell, de-duplicate by driver (a driver counts once per window, in their latest cell), count per cell in a sliding window (2 min, sliding every 10 s), emit aggregates.
- Aggregates → Redis (latest) + time-series store (history).
- Heatmap API reads the cells inside the requested box from Redis; for low zoom it reads pre-computed parent cells.
## Deep dives
- **Cells:** hexagons (H3) have equal neighbour distances, which makes smoothing and "nearby supply" cleaner than square geohashes.
- **Zoom:** compute aggregates at 2 or 3 resolutions in the stream job, so a city-wide view never sums millions of fine cells at read time.
- **Hot cities:** partition by city plus cell prefix so one busy city does not overload one worker.
- **Event time:** use the timestamp on the device with a watermark of a few seconds; drop or fold in very late points.
- **Client load:** responses are the same for everyone looking at the same city, so cache them for 5 to 10 s at the API or CDN.
## Trade-offs
- Exact counts need per-driver state; approximate sketches (HyperLogLog) cut memory if drivers can appear in many cells.
- Push vs poll: polling every 10 s with caching is simpler and cheap here; push only for the operations dashboard.`],

['ledger','Double-entry ledger (Stripe style)','H','Payments · Consistency · Auditing',
'Design an internal ledger service that records every money movement for merchants and answers "what is this account\'s balance" correctly, at any point in time.',
'Record transactions as balanced debits and credits across accounts|Return current balance and balance as of a past time|Never lose or double-count a movement, even with retries|Support reversals and corrections without editing history|Reconcile against bank and processor reports daily',
'50k ledger transactions/s at peak · 100M accounts · balances read 10× more than written · full history kept for 7+ years',
[['Double-entry: every transaction sums to zero','double.?entry|debit|credit|balanced|sum to zero'],['Append-only, immutable entries','append|immutable|never update|no update|insert.?only'],['Idempotency on writes','idempoten|unique|dedup|request.?id'],['Balance as a cached projection / snapshot','snapshot|materiali|cached balance|running balance|projection'],['Point-in-time balance queries','as of|point.?in.?time|historical|timestamp'],['Reversals instead of edits','revers|correct|compensat|refund entry'],['Consistency: one transaction, ACID per write','acid|transaction|serializ|atomic'],['Reconciliation with external reports','reconcil|settlement|report|match']],
`## Requirements
- Post a transaction made of two or more entries (debits and credits) that must balance.
- Read current balance, balance as of a time, and the entry history of an account.
- Exactly-once effect per transaction; full audit trail; corrections are new transactions.
## Estimates
- 50k txn/s × ~3 entries × ~150 B ≈ 22 MB/s ≈ 2 TB/day before indexes; years of history → tiered storage.
## API
- POST /transactions {idempotencyKey, entries:[{account, direction, amount, currency}], metadata} → 201 {txnId} (rejects if debits ≠ credits per currency)
- GET /accounts/{id}/balance?asOf=…
- GET /accounts/{id}/entries?cursor=…
## Data model
- transactions(txnId PK, idempotencyKey UNIQUE, createdAt, metadata)
- entries(txnId, accountId, direction, amount, currency, createdAt) append-only; index (accountId, createdAt)
- balances(accountId, currency, amount, lastEntryId, version): a projection, updated in the same DB transaction as the entries
- balance_snapshots(accountId, day, amount) for fast historical reads
## High-level design
- Ledger API validates (balanced, known accounts, currency) → one database transaction inserts the transaction row, its entries, and updates each touched balance with a conditional/versioned update.
- Partition (shard) by account; a transaction touching accounts on different shards is split into a two-leg flow through an internal clearing account, each leg atomic on its shard, coordinated by a saga.
- Change data capture streams entries to Kafka for reporting, search and the warehouse.
## Deep dives
- **Idempotency:** the unique idempotencyKey makes retries return the first txnId; callers pass their payment id as the key.
- **Hot accounts** (a platform fee account touched by every payment): spread it into N sub-accounts and sum them, or batch its entries every second.
- **Negative balance rules:** check inside the same transaction (balance - amount ≥ 0 via a conditional update).
- **Point-in-time:** nearest daily snapshot + sum of entries since then.
- **Reconciliation:** daily job matches ledger totals per processor/bank account against their settlement files; differences open investigation tickets.
## Trade-offs
- Strong consistency per shard over global serializability: cross-shard moves go through clearing accounts and become eventually consistent for a moment, but every leg balances.
- Storing a balance projection speeds reads but must be updated atomically with entries; a nightly job recomputes from entries to catch drift.`],

['password-reset','Password reset and account recovery','E','Security · Tokens · Email delivery',
'Design the "forgot password" flow for a large consumer app: a user asks for a reset, receives an email link, and sets a new password safely.',
'Request a reset by email without revealing whether the account exists|Send a one-time link that expires quickly|Let the user set a new password and sign out other sessions|Rate-limit abuse and alert the user about the change',
'200M users · 2k reset requests/s at peak during a breach wave · links valid 15 to 30 min',
[['Same response whether or not the email exists','enumerat|same response|whether.*exist|don.?t reveal|generic message'],['Random, single-use token','random|single.?use|one.?time|nonce|secure random'],['Store only a hash of the token','hash of the token|hashed token|store.*hash|sha.?256'],['Short expiry','expir|ttl|minutes'],['Rate limiting per user and IP','rate.?limit|throttl|captcha|per ip'],['Invalidate sessions and notify the user','session|sign.?out|revoke|notify|alert'],['Async email sending with a queue','queue|async|worker|email provider|ses|sendgrid'],['Password hashing (bcrypt / argon2)','bcrypt|argon|scrypt|pbkdf']],
`## Requirements
- Request reset → email with link → set new password → all old sessions revoked → confirmation email.
- No account enumeration; tokens cannot be guessed, reused or used late.
## Estimates
- Normal load is small; design for abuse spikes (2k/s) and email provider limits.
## API
- POST /password-resets {email} → 202 always, same body ("If an account exists, we sent an email").
- POST /password-resets/confirm {token, newPassword} → 204 or 400 (invalid/expired).
## Data model
- reset_tokens(tokenHash PK, userId, expiresAt, usedAt, requestIp) — only the SHA-256 of the token is stored, so a DB leak does not leak usable links.
## High-level design
- Auth service → rate limiter (per email, per IP, per device) → create a 128-bit random token, store its hash with a 20 min expiry → enqueue an email job → worker sends via the email provider with the link https://app/reset?token=….
- Confirm: hash the token, look it up, check not used and not expired, mark used in the same transaction as updating the password hash (argon2/bcrypt), bump the user's session version so all existing sessions and refresh tokens become invalid, send a "your password was changed" email.
## Deep dives
- **Enumeration:** identical response and similar timing for existing and unknown emails.
- **Only one live token:** new request invalidates older ones for that user.
- **Link leakage:** set Referrer-Policy no-referrer on the reset page, single use, short expiry, and do not log full URLs.
- **Abuse:** exponential cool-down per email, CAPTCHA after a few attempts per IP, and alerts on spikes.
- **Step-up:** for high-risk accounts also require a second factor (OTP or passkey) before allowing the change.
## Trade-offs
- Magic link vs 6-digit code: codes are easier on mobile but need strict attempt limits because they are guessable.
- Short expiry improves safety but frustrates slow email; 20 to 30 min is a common balance.`],

['chat-history-store','Chat history storage for an AI assistant','M','Data modelling · Wide-column stores · Streaming',
'Design the storage behind a ChatGPT-like assistant: every user has many conversations, each a long list of messages, and the app must load, continue, search and delete them quickly.',
'Create conversations and append user and assistant messages (assistant replies stream in)|Load the latest messages of a conversation fast; scroll back through older ones|List a user\'s conversations, newest first, with titles|Search past conversations|Delete a conversation or the whole account for privacy',
'100M users · 1B messages/day (~12k writes/s, peaks 50k) · p99 load under 100 ms',
[['Estimate writes and storage','per second|writes/s|\\btb\\b|\\bpb\\b|storage'],['Partition by conversation, cluster by message order','partition|cluster|conversation.?id|sort key|wide.?column|cassandra|dynamo|bigtable'],['Separate table for a user\'s conversation list','user.?id.*conversation|conversation list|inbox|by user'],['Time-ordered message ids','snowflake|ulid|uuidv7|time.?ordered|sequence'],['Handle streamed assistant replies','stream|partial|chunk|final|token'],['Search with a separate index','search|elasticsearch|opensearch|index|vector'],['Deletion and retention','delet|ttl|retention|tombstone|gdpr|privacy'],['Cache hot conversations','cache|redis']],
`## Requirements
- Append messages, load recent, paginate back, list conversations, search, delete. Reads of the active conversation dominate.
## Estimates
- 1B messages/day × ~1 KB (with metadata) ≈ 1 TB/day; years of data → petabytes; a wide-column store scales this linearly.
## API
- POST /conversations → {id}; POST /conversations/{id}/messages {role, content}
- GET /conversations/{id}/messages?before=msgId&limit=50
- GET /users/me/conversations?cursor=… ; GET /search?q=… ; DELETE /conversations/{id}
## Data model
- messages: partition key conversationId, clustering key messageId (time-ordered, e.g. ULID) descending → "latest 50" is one partition read.
- conversations_by_user: partition userId, clustering lastActivityAt desc → conversation list.
- Very long conversations: bucket the partition (conversationId + month) to keep partitions small.
## High-level design
- Chat API → message service → Cassandra/DynamoDB/Bigtable. The model's streamed reply is buffered in memory or Redis and written once when complete (plus checkpoints every few seconds so a crash loses little).
- Message events → Kafka → search indexer (OpenSearch, optionally vector embeddings for semantic search) and analytics.
- Redis caches the active conversation's recent messages.
## Deep dives
- **Ordering:** time-ordered ids from the server, not client clocks; the assistant message id comes after the user message it answers.
- **Delete:** mark conversation deleted, hide immediately, then a background job deletes partitions and search documents; account deletion walks conversations_by_user.
- **Context for the model:** the app reads the last N messages (or a stored summary) within the token budget; store summaries as their own rows.
## Trade-offs
- Wide-column stores give cheap appends and partition reads but weak secondary queries, hence the separate search index and the by-user table (denormalised on purpose).`],

['book-marketplace','Book marketplace with many sellers','M','Catalog · Inventory · Search · Orders',
'Design a platform where many independent sellers list books (new and used copies) and buyers search, compare offers and order.',
'Sellers list copies of a book with condition, price and stock|Buyers search by title, author or ISBN and see all offers for a book|Place orders that reserve stock and take payment|Sellers update prices and stock in bulk|Show order status and seller ratings',
'50M books (ISBNs) · 500M offers · 20k searches/s · 2k orders/s peak · bulk price feeds of millions of rows per seller',
[['Separate catalog (book) from offers (seller listings)','catalog|isbn|offer|listing|product vs'],['Search index for title / author / ISBN','search|elasticsearch|opensearch|inverted index|typeahead'],['Reserve stock atomically to avoid overselling','reserv|oversell|conditional|atomic|for update|decrement'],['Orders as a state machine / saga with payment','state machine|saga|order status|payment|outbox'],['Bulk seller feeds processed asynchronously','bulk|feed|batch|csv|async|queue|kafka'],['Cache hot book pages and offer lists','cache|redis|cdn'],['Idempotent order placement','idempoten|dedup|request.?id'],['Split an order across sellers','multiple sellers|per seller|split|sub.?order']],
`## Requirements
- Catalog of books, many offers per book, search, buy, seller tools. Correct stock, fast search.
## Estimates
- 20k searches/s → search cluster; 2k orders/s → partitioned order DB; offers change often from feeds.
## API
- GET /search?q=… → books with best price; GET /books/{isbn}/offers?condition=…
- POST /orders {idempotencyKey, items:[{offerId, qty}]} → 201 {orderId, subOrders}
- POST /sellers/me/feeds (file) → 202 {feedId}; GET /feeds/{id}
## Data model
- books(isbn PK, title, authors, edition…) — one shared catalog, deduplicated by ISBN.
- offers(offerId PK, isbn, sellerId, condition, priceMinor, qty, version), index (isbn, priceMinor).
- orders(orderId, buyerId, status), sub_orders per seller (each ships and is paid out separately).
## High-level design
- Search service (OpenSearch) indexes books plus a summary of offers (min price per condition); updated from offer change events.
- Offer service owns stock and price; order service reserves stock with UPDATE offers SET qty = qty - :n WHERE offerId = :id AND qty >= :n, creates sub-orders, then runs the payment saga; on failure it releases stock.
- Feed processor: uploads land in object storage, workers parse in chunks, validate, upsert offers, publish change events; progress and row errors reported back.
## Deep dives
- **Reservation expiry:** a cart hold for 10 min with a TTL and a sweeper that returns stock.
- **Catalog matching:** seller listings without ISBN go through fuzzy matching (title + author + edition) into a review queue.
- **Price freshness vs search load:** search shows "from ₹X" refreshed within seconds by events; the offer page reads the live offer service.
- **Payouts:** each sub-order credits the seller in a ledger; payout runs weekly minus fees.
## Trade-offs
- One catalog + many offers avoids duplicate book pages but needs matching work.
- Search is eventually consistent with stock; the order step is the strongly consistent check.`]
];
