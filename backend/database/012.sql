CREATE TABLE IF NOT EXISTS branch_currency (
 bid INT PRIMARY KEY,
 currency ENUM('INR','USD','EUR','GBP','AED') NOT NULL,
 FOREIGN KEY (bid) REFERENCES businesses(id)
);
