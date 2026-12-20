CREATE TABLE reactions(story INTEGER REFERENCES stories(id), reader TEXT, PRIMARY KEY(story,reader));
CREATE TABLE wallets(day TEXT PRIMARY KEY, remaining INTEGER NOT NULL CHECK(remaining>=0));
CREATE TABLE reservations(request TEXT PRIMARY KEY, day TEXT NOT NULL REFERENCES wallets(day), cost INTEGER NOT NULL CHECK(cost>0));
CREATE TRIGGER debit AFTER INSERT ON reservations BEGIN
 UPDATE wallets SET remaining=remaining-new.cost WHERE day=new.day;
END;
CREATE TABLE receipt(kind TEXT NOT NULL, event_key TEXT NOT NULL, PRIMARY KEY(kind,event_key), FOREIGN KEY(kind,event_key) REFERENCES effects(kind,event_key));
CREATE TRIGGER acknowledge AFTER INSERT ON receipt BEGIN
 UPDATE effects SET delivered=1 WHERE kind=new.kind AND event_key=new.event_key;
END;
