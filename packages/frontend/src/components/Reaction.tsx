"use client"
import { transformUrl } from "@/logic/HandleBluesky";
import { useLocale } from "@/state/Locale";
import { useViewerStore } from "@/state/Viewer";
import { useEffect, useState } from "react";
//import { BiCommentCheck, BiHeart, BiRepost } from "react-icons/bi";
import { Box, Loader, Text, UnstyledButton } from "@mantine/core";
import { Repeat2, Heart, MessageSquareText } from 'lucide-react';

interface Props {
  atUriPost: string;
  atUriBlur: string;
}

const Reaction: React.FC<Props> = ({ atUriPost, atUriBlur }) => {
  const [repostCount, setRepostCount] = useState<number | null>(null);
  const [quoteCount, setQuoteCount] = useState<number | null>(null);
  const [likeCount, setLikeCount] = useState<number | null>(null);
  const [intent, setIntent] = useState<number | null>(null);
  const isHideReactions = useViewerStore((state) => state.isHideReactions);
  const setIsHideReactions = useViewerStore((state) => state.setIsHideReactions);
  const { localeData: locale } = useLocale();
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {

        const intentResult = await fetch(
          `https://constellation.microcosm.blue/links?target=${transformUrl(atUriBlur)}&collection=app.bsky.feed.post&path=.facets%5B%5D.features%5Bapp.bsky.richtext.facet%23link%5D.uri`
        );

        if (!intentResult.ok) {
          throw new Error("Network response was not ok");
        }
        const intentResultJson = await intentResult.json();
        const intent = (intentResultJson as { total?: number }).total || 0;

        let response

        try {
          response = await fetch(
            `https://constellation.microcosm.blue/links/all?target=${encodeURIComponent(atUriPost)}`
          );
          if (!response.ok) {
            throw new Error("Network response was not ok");
          }
        } catch (e) {
          console.error(e)
          throw new Error("Network response was not ok");

        }
        const data = (await response.json()) as {
          links?: {
            [key: string]: {
              [key: string]: {
                records?: number;
              };
            };
          };
        };
        const count = data.links?.["app.bsky.feed.repost"]?.[".subject.uri"]?.records || 0;
        setRepostCount(count);
        setLikeCount(data.links?.["app.bsky.feed.like"]?.[".subject.uri"]?.records || 0)
        setQuoteCount(data.links?.["app.bsky.feed.post"]?.[".embed.record.uri"]?.records || 0)
        setIntent(intent)


      } catch (error) {
        console.error("Error fetching data:", error);
      }

      setIsLoading(false);
    };

    void fetchData();
  }, [atUriPost, atUriBlur]);

  const reactionItems = [
    { key: "intent", count: intent, icon: <MessageSquareText size={18} /> },
    {
      key: "reposts",
      count: repostCount !== null && quoteCount !== null ? repostCount + quoteCount : null,
      icon: <Repeat2 size={20} />,
    },
    { key: "likes", count: likeCount, icon: <Heart size={20} /> },
  ];

  return (
    <UnstyledButton
      type="button"
      data-testid="post-reactions"
      display="flex"
      fz="sm"
      c="dimmed"
      style={{ alignItems: "center", gap: 8 }}
      onClick={() => setIsHideReactions(!isHideReactions)}
    >
      {isLoading ? (
        <Loader type="dots" size="sm" />
      ) : isHideReactions ? (
        locale.Post_ViewReactions
      ) : (
        <>
          {reactionItems.map(({ key, count, icon }) => (
            count !== null && count > 0 ? (
              <Box key={key} component="span" display="flex" style={{ alignItems: "center", gap: 2 }}>
                {icon}
                <Text component="span" inherit>{count}</Text>
              </Box>
            ) : null
          ))}
        </>
      )}
    </UnstyledButton>
  );
};

export default Reaction;
