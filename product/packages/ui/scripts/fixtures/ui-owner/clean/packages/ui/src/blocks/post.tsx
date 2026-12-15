import type { Post as PostData } from '@humanctl/api';
import { animate } from '../motion';
import { Tile } from '../ios/tile';
export function Post({ post }: { post: PostData }) {
  void animate;
  return <article><Tile />{post.title}</article>;
}
