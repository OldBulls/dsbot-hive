// Darwin 单次宿主助手。工作目录必须是上级已经独占的目标根。
#include <sys/stat.h>
#include <sys/acl.h>
#include <fcntl.h>
#include <unistd.h>
#include <uuid/uuid.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

#define REQUIRE(x) do { if (!(x)) return 1; } while (0)
int main(void) {
    char name[43]={0};
    if (fread(name,1,42,stdin)!=42) return 0;
    uuid_t operation,nonce;
    REQUIRE(!strncmp(name,"build-",6) && uuid_parse(name+6,operation)==0);
    uuid_generate_random(nonce);
    // 创建时原子附加一次性、非继承的拒绝项。不给任何主体新增权限。
    filesec_t sec=filesec_init();
    mode_t mode=0700;
    acl_t acl=acl_init(1);
    acl_entry_t entry;
    acl_permset_t perms;
    REQUIRE(sec && acl && !acl_create_entry(&acl,&entry));
    REQUIRE(!acl_set_tag_type(entry,ACL_EXTENDED_DENY));
    REQUIRE(!acl_set_qualifier(entry,nonce));
    REQUIRE(!acl_get_permset(entry,&perms) && !acl_add_perm(perms,ACL_WRITE_SECURITY));
    REQUIRE(!filesec_set_property(sec,FILESEC_MODE,&mode));
    REQUIRE(!filesec_set_property(sec,FILESEC_ACL,&acl));
    REQUIRE(!mkdirx_np(name,sec));
    int fd=open(name,O_RDONLY|O_DIRECTORY|O_NOFOLLOW);
    struct stat s;
    REQUIRE(fd>=0 && !fstat(fd,&s) && S_ISDIR(s.st_mode) && (s.st_mode&0777)==0700);
    acl_t got=acl_get_fd_np(fd,ACL_TYPE_EXTENDED);
    REQUIRE(got);
    int found=0;
    for(int pos=ACL_FIRST_ENTRY; acl_get_entry(got,pos,&entry)==0; pos=ACL_NEXT_ENTRY){
        acl_tag_t tag;
        void *q=acl_get_qualifier(entry);
        REQUIRE(q && !acl_get_tag_type(entry,&tag));
        int match=tag==ACL_EXTENDED_DENY && !memcmp(q,nonce,sizeof(nonce));
        acl_free(q);
        if(match){
            REQUIRE(!acl_delete_entry(got,entry));
            REQUIRE(!acl_set_fd_np(fd,got,ACL_TYPE_EXTENDED));
            found=1;
            break;
        }
    }
    REQUIRE(found && !fstat(fd,&s) && s.st_ino && s.st_birthtimespec.tv_sec>0);
    printf("%llu/%llu/%lld%09ld\n",(unsigned long long)s.st_dev,(unsigned long long)s.st_ino,
        (long long)s.st_birthtimespec.tv_sec,s.st_birthtimespec.tv_nsec);
    fflush(stdout);
    // 原目录描述符保留至本次宿主关闭管道。
    (void)getchar();
    return 0;
}
