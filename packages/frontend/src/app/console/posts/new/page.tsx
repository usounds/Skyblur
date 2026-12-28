import { PostComposerRouteScaffold } from "@/components/post-composer/PostComposerRouteScaffold";

export default async function NewPostPage({ searchParams }: { searchParams: Promise<{ draft?: string | string[] }> }) {
  const { draft } = await searchParams;
  return <PostComposerRouteScaffold mode="create" draftIdParam={typeof draft === "string" ? draft : undefined} />;
}
