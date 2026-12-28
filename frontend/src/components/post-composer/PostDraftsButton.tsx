"use client";

import { ActionIcon, Button, Checkbox, Group, Modal, Stack, Text, UnstyledButton, Badge } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Files, Globe, Lock, Users, Trash2 } from "lucide-react";
import classes from "./PostDraftsButton.module.css";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale } from "@/state/Locale";
import { deletePostDraft, draftPreview, listPostDrafts, type PostDraft } from "@/state/PostDrafts";

export function PostDraftsButton({ did }: { did: string }) {
  const { localeData: locale, locale: language } = useLocale();
  const router = useRouter();
  const [drafts, setDrafts] = useState<PostDraft[]>([]);
  const [opened, setOpened] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    listPostDrafts(did).then(items => {
      if (active) { setDrafts(items); setLoaded(true); }
    }).catch(() => {
      if (active) notifications.show({ color: "red", message: locale.PostComposer_DraftError });
    });
    return () => { active = false; };
  }, [did, locale.PostComposer_DraftError]);

  const [selecting, setSelecting] = useState(false);
  const labels = {
    public: locale.CreatePost_VisibilityPublic,
    login: locale.CreatePost_VisibilityLogin,
    password: locale.CreatePost_VisibilityPassword,
    list: locale.CreatePost_VisibilityList,
    followers: locale.CreatePost_VisibilityFollowers,
    following: locale.CreatePost_VisibilityFollowing,
    mutual: locale.CreatePost_VisibilityMutual,
  };
  const dateFormat = new Intl.DateTimeFormat(language, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });

  function openList() {
    setSelectedIds([]);
    setSelecting(false);
    setOpened(true);
    void listPostDrafts(did).then(items => {
      setDrafts(items);
      setLoaded(true);
    }).catch(() => notifications.show({ color: "red", message: locale.PostComposer_DraftError }));
  }

  async function removeSelected() {
    setDeleting(true);
    try {
      await Promise.all(selectedIds.map(id => deletePostDraft(did, id)));
      setDrafts(await listPostDrafts(did));
      setConfirming(false);
      setSelectedIds([]);
      setSelecting(false);
    } catch {
      notifications.show({ color: "red", message: locale.PostComposer_DraftError });
    } finally {
      setDeleting(false);
    }
  }

  function toggle(id: string) {
    setSelectedIds(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]);
  }

  return <>
    <Button variant="light" radius="md" h={42} leftSection={<Files size={17} />}
      aria-label={loaded ? `${locale.PostComposer_Drafts} (${drafts.length})` : locale.PostComposer_Drafts}
      rightSection={drafts.length > 0 && <Badge circle variant="filled" size="md">{drafts.length}</Badge>}
      onClick={openList}>
      {locale.PostComposer_Drafts}
    </Button>
    <Modal opened={opened} onClose={() => setOpened(false)} centered radius="lg" size="lg" padding="lg"
      styles={{ title: { flex: 1 }, header: { gap: 8 } }}
      title={<Group justify="space-between" wrap="nowrap">
        <Text component="span" fw={700} size="lg">{locale.PostComposer_Drafts}</Text>
        {drafts.length > 1 && <Button size="xs" variant="subtle" disabled={deleting} onClick={() => {
          setSelecting(!selecting);
          setSelectedIds([]);
        }}>{selecting ? locale.DeleteList_CancelButton : locale.PostComposer_DraftBulkDelete}</Button>}
      </Group>}>
      {loaded && !drafts.length && <Stack align="center" py="xl" gap="sm">
        <Files size={34} strokeWidth={1.5} color="var(--mantine-color-dimmed)" />
        <Text fw={500}>{locale.PostComposer_DraftEmpty}</Text>
      </Stack>}
      <div style={{ maxHeight: "52dvh", overflowY: "auto" }}>
        {drafts.map(draft => {
          const preview = draftPreview(draft.data, locale.CreatePost_OmmitChar) || locale.PostComposer_Drafts;
          const visibility = draft.data.visibility ?? "public";
          const Icon = visibility === "public" ? Globe : visibility === "password" ? Lock : Users;
          return <Group key={draft.id} wrap="nowrap" gap="sm" style={{ borderTop: "1px solid var(--mantine-color-default-border)" }}>
            <UnstyledButton py="md" disabled={deleting} style={{ flex: 1, minWidth: 0, textAlign: "left" }}
              onClick={() => selecting ? toggle(draft.id) : router.push(`/console/posts/new?draft=${encodeURIComponent(draft.id)}`)}>
              <Group wrap="nowrap" gap="xs">
                <Stack gap={7} style={{ flex: 1, minWidth: 0 }}>
                  <Text lineClamp={2} fw={500} style={{ overflowWrap: "anywhere" }}>{preview}</Text>
                  <Group gap={6} c="dimmed" fz="xs">
                    <Icon size={14} />{labels[visibility]}<span>·</span>{dateFormat.format(draft.updatedAt)}
                  </Group>
                </Stack>
              </Group>
            </UnstyledButton>
            <div className={classes.control}>
              {selecting ? <Checkbox aria-label={preview} checked={selectedIds.includes(draft.id)}
              disabled={deleting} onChange={() => toggle(draft.id)} /> :
              <ActionIcon variant="subtle" color="red" size="lg" disabled={deleting}
              aria-label={`${locale.DeleteList_DeleteButton} ${preview}`}
              className={classes.remove} onClick={() => {
                setSelectedIds([draft.id]);
                setConfirming(true);
              }}>
              <Trash2 size={17} />
              </ActionIcon>}
            </div>
          </Group>;
        })}
      </div>
      <div className={classes.footer}>
        <Text size="xs" c="dimmed" ta="center" style={{ visibility: selecting ? "hidden" : "visible" }}>
          {locale.PostComposer_DraftLocal}
        </Text>
        {selecting && <Button fullWidth color="red" variant="light" leftSection={<Trash2 size={16} />}
          disabled={!selectedIds.length} loading={deleting} onClick={() => setConfirming(true)}>
          {locale.DeleteList_DeleteButton}
        </Button>}
      </div>
    </Modal>
    <Modal opened={confirming} onClose={() => setConfirming(false)} centered radius="lg"
      closeOnEscape={!deleting} closeOnClickOutside={!deleting} withCloseButton={!deleting}
      title={locale.PostComposer_DraftDeleteConfirm}>
      <Stack gap="xs" mah="40dvh" style={{ overflowY: "auto" }}>
        {drafts.filter(draft => selectedIds.includes(draft.id)).map(draft =>
          <Text key={draft.id} size="sm" lineClamp={2} style={{ overflowWrap: "anywhere" }}>
            {draftPreview(draft.data, locale.CreatePost_OmmitChar) || locale.PostComposer_Drafts}
          </Text>)}
      </Stack>
      <Group justify="flex-end" mt="lg">
        <Button variant="default" data-autofocus disabled={deleting} onClick={() => setConfirming(false)}>
          {locale.DeleteList_CancelButton}
        </Button>
        <Button color="red" loading={deleting} onClick={removeSelected}>{locale.DeleteList_DeleteButton}</Button>
      </Group>
    </Modal>
  </>;
}
