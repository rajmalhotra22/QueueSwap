CREATE TABLE IF NOT EXISTS credits(
 id INT PRIMARY KEY AUTO_INCREMENT,invoice INT NOT NULL,actor INT NOT NULL,stamp BIGINT NOT NULL,
 amount BIGINT NOT NULL,reason VARCHAR(180) NOT NULL,kind ENUM('refund','adjustment') NOT NULL,
 reference VARCHAR(60) NOT NULL,UNIQUE(invoice,reference),INDEX(stamp),
 FOREIGN KEY(invoice) REFERENCES invoices(id),FOREIGN KEY(actor) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS requests(
 id INT PRIMARY KEY AUTO_INCREMENT,bid INT NOT NULL,plan VARCHAR(20) NOT NULL,
 stamp BIGINT NOT NULL,decision ENUM('approved','declined'),actor INT,
 FOREIGN KEY(bid) REFERENCES businesses(id),FOREIGN KEY(actor) REFERENCES users(id),
 FOREIGN KEY(plan) REFERENCES plans(name), INDEX(bid,decision)
);
CREATE TABLE IF NOT EXISTS renewals(
 subscription INT PRIMARY KEY,FOREIGN KEY(subscription) REFERENCES subscriptions(id)
);
CREATE TABLE IF NOT EXISTS appeals(
 token INT PRIMARY KEY,reason VARCHAR(180) NOT NULL,stamp BIGINT NOT NULL,
 FOREIGN KEY(token) REFERENCES tickets(id)
);
