-- 只供已获准的初始化事务加载。检索与任务写入均不执行建表。
CREATE TABLE vi_scope(owner TEXT,space TEXT,PRIMARY KEY(owner,space)) STRICT;
CREATE TABLE vi_event(
 seq INTEGER PRIMARY KEY, owner TEXT NOT NULL, space TEXT NOT NULL,
 task TEXT NOT NULL, action TEXT NOT NULL, event TEXT NOT NULL, digest TEXT NOT NULL,
 item TEXT NOT NULL, family TEXT NOT NULL, rev INTEGER NOT NULL, work TEXT, evidence TEXT NOT NULL,
 receipt TEXT NOT NULL, UNIQUE(owner,space,task,action,event), UNIQUE(owner,space,seq),
 FOREIGN KEY(owner,space) REFERENCES vi_scope
) STRICT;
CREATE TABLE vi_method(
 owner TEXT,space TEXT,item TEXT,rev INTEGER,seq INTEGER NOT NULL, family TEXT NOT NULL,
 params TEXT NOT NULL, state TEXT NOT NULL, author TEXT NOT NULL, tag TEXT NOT NULL,
 PRIMARY KEY(owner,space,item,rev), FOREIGN KEY(owner,space,seq) REFERENCES vi_event(owner,space,seq)
) STRICT;
CREATE INDEX vi_lookup ON vi_method(owner,space,state,family,item,rev);
CREATE TABLE vi_stop(owner TEXT,space TEXT,family TEXT,seq INTEGER NOT NULL,
 PRIMARY KEY(owner,space,family),FOREIGN KEY(owner,space,seq) REFERENCES vi_event(owner,space,seq)) STRICT;
CREATE UNIQUE INDEX vi_adopt ON vi_event(owner,space,item,rev,work) WHERE action='adopt';

CREATE TABLE vi_alias(owner TEXT,space TEXT,task TEXT,action TEXT,event TEXT,digest TEXT NOT NULL,seq INTEGER NOT NULL,
 PRIMARY KEY(owner,space,task,action,event),FOREIGN KEY(owner,space,seq) REFERENCES vi_event(owner,space,seq)) STRICT;
