# 投票图片

Cloudflare Worker 通过 `VOTE_IMAGES` 绑定读取独立的私有 R2 Standard 桶。使用现有服务端上传权限校验。数据库保存原有逻辑路径，`refs/<路径>` 指向文件组的 SHA-256 版本。先写入全部 `blobs/<版本>/` 对象，再发布引用。引用地址禁止缓存，文件地址可缓存一年。旧版本供已经打开的页面使用，多个图片路径可以共用一套文件。提名转正只复制引用。删除单个引用时不能同时删除共享文件。

## 从 Supabase 复制

在切换写入前，从指定项目的数据库导出清单到被 Git 忽略的本机文件。把下列查询中的 `PROJECT_REF` 替换为项目 ref；导出的文件内容是查询结果中的 JSON 对象。

```sql
select jsonb_build_object('project', 'PROJECT_REF', 'bucket', 'vote-images', 'objects',
  jsonb_agg(jsonb_build_object('name', name, 'version', version,
    'size', metadata->>'size', 'etag', metadata->>'eTag') order by name))
from storage.objects where bucket_id = 'vote-images'
  and archived_at is null and not coalesce(is_delete_marker, false);
```

使用 Node.js 24 和项目锁定的依赖（nvm 用户先运行 `nvm use`）。先创建专用私有桶，使用 Wrangler 登录或配置仅有目标账号 R2 权限的 `CLOUDFLARE_API_TOKEN`。在仓库目录运行：

```sh
npm run media:migrate -- --manifest .local/vote-images.json --prepare
npm run media:migrate -- --manifest .local/vote-images.json --account ACCOUNT_ID --bucket BUCKET --apply
npm run media:migrate -- --manifest .local/vote-images.json --account ACCOUNT_ID --bucket BUCKET --verify
```

工具按源版本缓存本地下载，检查长度和清单中的 MD5（如有），从实际字节识别格式，生成 JPEG 缩略图。上传后从 R2 读回并校验 SHA-256、内容类型和逻辑引用。重复运行复用相同内容，遇到站点已更新的引用会停止。迁移不会删除源文件。

切换前再核对最新清单的名称和版本，补齐迁移期间的变化。应用 `bracket_vote_image_cache_state` 数据库迁移后发布 Worker。用相同逻辑地址检查原图和各档缩略图，确认文件地址返回正确尺寸和长期缓存头。旧 Supabase 直链在保留源文件期间可访问。若需要恢复旧写入后端，须先将切换后新增或更新的原图按逻辑路径同步回去。
