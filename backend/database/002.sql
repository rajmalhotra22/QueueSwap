CREATE TABLE IF NOT EXISTS migrations(version INT PRIMARY KEY, applied TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS schedules(bid INT PRIMARY KEY, rules JSON NOT NULL, FOREIGN KEY(bid) REFERENCES businesses(id));
CREATE TABLE IF NOT EXISTS counters(
 id INT PRIMARY KEY AUTO_INCREMENT, bid INT NOT NULL, name VARCHAR(30) NOT NULL,
 capacity INT NOT NULL DEFAULT 500, mode ENUM('open','closed','break','disabled','archived') DEFAULT 'open',
 UNIQUE(bid,name), FOREIGN KEY(bid) REFERENCES businesses(id)
);
CREATE TABLE IF NOT EXISTS counter_services(
 cid INT, sid INT, PRIMARY KEY(cid,sid), INDEX(sid,cid),
 FOREIGN KEY(cid) REFERENCES counters(id), FOREIGN KEY(sid) REFERENCES services(id)
);
CREATE TABLE IF NOT EXISTS appointments(
 token INT PRIMARY KEY, duration INT NOT NULL, requiresApproval BOOLEAN NOT NULL,
 FOREIGN KEY(token) REFERENCES tickets(id)
);
CREATE TABLE IF NOT EXISTS allocations(
 token INT PRIMARY KEY, cid INT NOT NULL, issued BIGINT NOT NULL, INDEX(issued), INDEX(cid,token),
 FOREIGN KEY(token) REFERENCES tickets(id), FOREIGN KEY(cid) REFERENCES counters(id)
);
