CREATE TABLE product_enquiries (
 id TEXT PRIMARY KEY,
 request_hash TEXT NOT NULL UNIQUE,
 content_hash TEXT NOT NULL,
 email_hash TEXT NOT NULL,
 ip_hash TEXT NOT NULL,
 payload_encrypted TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewed','closed')),
 revision INTEGER NOT NULL DEFAULT 1,
 outbox_id TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 updated_by TEXT
);
--> statement-breakpoint
CREATE INDEX idx_enquiries_created ON product_enquiries(created_at,id);
--> statement-breakpoint
CREATE INDEX idx_enquiries_email ON product_enquiries(email_hash,created_at);
--> statement-breakpoint
CREATE INDEX idx_enquiries_ip ON product_enquiries(ip_hash,created_at);
