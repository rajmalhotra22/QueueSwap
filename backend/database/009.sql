CREATE TABLE IF NOT EXISTS point_expiry(
 reward INT PRIMARY KEY,expires BIGINT NOT NULL,FOREIGN KEY(reward) REFERENCES rewards(id),INDEX(expires)
);
CREATE TABLE IF NOT EXISTS service_points(
 sid INT PRIMARY KEY,points INT NOT NULL,FOREIGN KEY(sid) REFERENCES services(id)
);
