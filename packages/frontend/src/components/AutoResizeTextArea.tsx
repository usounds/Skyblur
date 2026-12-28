
import en from "@/locales/en";
import { Box, Button, Group, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useRef } from "react";
import classes from './AutoResizeTextArea.module.css';

type AutoResizeTextAreaProps = {
    text: string;
    setPostText: (value: string) => void;
    disabled: boolean;
    placeHolder: string;
    locale: typeof en;
    max: number;
    isEnableBrackets: boolean;
    error?: string
};

const AutoResizeTextArea: React.FC<AutoResizeTextAreaProps> = ({
    text,
    setPostText,
    disabled,
    placeHolder,
    locale,
    max,
    isEnableBrackets,
    error
}) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const adjustHeight = useCallback(() => {
        const textarea = textareaRef.current;
        if (textarea) {
            textarea.style.height = "auto"; // 高さをリセット
            const scrollHeight = textarea.scrollHeight;
            // 最大高さを400pxに制限
            if (scrollHeight > 400) {
                textarea.style.height = "400px";
                textarea.style.overflowY = "auto";
            } else {
                textarea.style.height = `${scrollHeight}px`;
                textarea.style.overflowY = "hidden";
            }
        }
    }, []);

    const handleTextChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
        setPostText(event.target.value);
    };

    const handleAddBrackets = () => {
        if (!textareaRef.current) return;

        const textarea = textareaRef.current;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;

        if (start === end) {
            notifications.show({
                title: locale.CreatePost_AddBrackets,
                message: locale.CreatePost_SelectTextForBrackets,
                color: "yellow",
            });
            textarea.focus();
            return;
        }

        const value = textarea.value;
        const selectedText = value.substring(start, end);
        const updatedText =
            value.substring(0, start) + `[${selectedText}]` + value.substring(end);

        // テキストを更新
        setPostText(updatedText);

        // カーソルの位置を調整
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + selectedText.length + 2;
    };

    useEffect(() => {
        adjustHeight();
    }, [text, adjustHeight]);

    return (
        <Box mt={8}>
            <Textarea
                ref={textareaRef}
                value={text}
                onChange={handleTextChange}
                disabled={disabled}
                placeholder={placeHolder}
                styles={{
                    input: {
                        fontSize: 16,
                        paddingRight: !disabled ? '16px' : undefined,
                    },
                }}
                classNames={{ input: classes.input }}
                maxLength={max}
                minRows={2}
            />
            {!disabled && (
                <Group justify="flex-end" mt={4}>
                    <Text size="sm" c="dimmed">
                        {text.length.toLocaleString()}/{max.toLocaleString()}
                    </Text>
                </Group>
            )}
            {error && <Text size="sm" c="red" mt={4}>{error}</Text>}
            {isEnableBrackets && (
                <Box className={classes.bracketActions}>
                    <Button size="large" onClick={handleAddBrackets} disabled={text.length === 0}>
                        {locale.CreatePost_AddBrackets}
                    </Button>
                </Box>
            )}
        </Box>
    );
};

export default AutoResizeTextArea;
