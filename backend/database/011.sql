CREATE TABLE IF NOT EXISTS subscription_receipts(
 subscription INT PRIMARY KEY, reference VARCHAR(60) NOT NULL UNIQUE,
 amount BIGINT NOT NULL, method ENUM('Cash','UPI','Card','Other') NOT NULL,
 stamp BIGINT NOT NULL, actor INT NOT NULL,
 FOREIGN KEY(subscription) REFERENCES subscriptions(id), FOREIGN KEY(actor) REFERENCES users(id)
);
