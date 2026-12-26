CREATE TABLE IF NOT EXISTS forecasts(
 token INT PRIMARY KEY, predicted BIGINT NOT NULL, samples INT NOT NULL,
 FOREIGN KEY(token) REFERENCES tickets(id)
);
