import { Button } from '@base-ui/react/button';
import { openDb } from '@humanctl/db';
import { validatePost } from '@humanctl/api';
import type { Post as PostData } from '@humanctl/api';
import { listApps } from '../../../../apps/web/src/list';

export function Post({ post }: { post: PostData }) {
  openDb(); listApps(); validatePost(post);
  return <Button>{post.title}</Button>;
}
