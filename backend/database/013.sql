CREATE TABLE IF NOT EXISTS counter_history (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cid INT NOT NULL,
 stamp BIGINT NOT NULL,
 available BOOLEAN NOT NULL,
 INDEX(cid,stamp,id),
 FOREIGN KEY(cid) REFERENCES counters(id)
);
INSERT INTO counter_history(cid,stamp,available)
 SELECT d.id,ROUND(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000),
 d.mode='open' AND NOT EXISTS(SELECT 1 FROM shifts f WHERE f.bid=d.bid AND f.desk=d.name AND f.resting=1)
 FROM counters d LEFT JOIN counter_history h ON h.cid=d.id WHERE h.id IS NULL;
