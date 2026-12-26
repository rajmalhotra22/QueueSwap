CREATE TABLE IF NOT EXISTS invoices(
 id INT PRIMARY KEY AUTO_INCREMENT, token INT NOT NULL UNIQUE, issuer INT NOT NULL,
 issued BIGINT NOT NULL, snapshot JSON NOT NULL, total BIGINT NOT NULL,
 FOREIGN KEY(token) REFERENCES tickets(id), FOREIGN KEY(issuer) REFERENCES users(id), INDEX(issued)
);
CREATE TABLE IF NOT EXISTS payments(
 invoice INT PRIMARY KEY, employee INT NOT NULL, stamp BIGINT NOT NULL,
 method ENUM('Cash','UPI','Card','Other') NOT NULL,
 FOREIGN KEY(invoice) REFERENCES invoices(id), FOREIGN KEY(employee) REFERENCES users(id), INDEX(stamp)
);
