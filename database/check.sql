BEGIN;
DO $$
DECLARE u uuid; s uuid; f uuid; v uuid; c uuid;
BEGIN
INSERT INTO users(email,password) values('test@local','test') returning id into u;
INSERT INTO spaces(org,name) values(gen_random_uuid(),'invalid');
EXCEPTION WHEN foreign_key_violation THEN
INSERT INTO users(email,password) values('test@local','test') returning id into u;
WITH o AS (insert into orgs(name) values('test') returning id) insert into spaces(org,name) select id,'test' from o returning id into s;
insert into entries(uid,space,name) values(u,s,'x') returning id into f;
insert into versions(file,bytes,digest) values(f,2,'test') returning id into v;
insert into chunks(uid,digest,bytes) values(u,repeat('a',64),1) returning id into c;
insert into manifest values(v,0,c),(v,1,c);
assert (select refs=2 from chunks where id=c);
begin insert into manifest values(v,1,c);raise exception 'duplicate allowed';exception when unique_violation then null;end;
delete from versions where id=v;
assert (select refs=0 from chunks where id=c);
END $$;
ROLLBACK;
