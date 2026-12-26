CREATE TABLE IF NOT EXISTS vouchers(
 reward INT PRIMARY KEY,amount INT NOT NULL,expires BIGINT NOT NULL,invoice INT UNIQUE,
 FOREIGN KEY(reward) REFERENCES rewards(id),FOREIGN KEY(invoice) REFERENCES invoices(id)
);
