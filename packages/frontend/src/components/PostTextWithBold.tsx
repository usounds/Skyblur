import type { ReactNode } from 'react';

type TextSegment = {
  text: string;
  isBracketed: boolean;
};

const URL_PATTERN = /https?:\/\/[-_.!~*'a-zA-Z0-9;/?:@&=+$,%#\u3000-\u30FE\u4E00-\u9FA0\uFF01-\uFFE3]+/g;

// 括弧のバリデーション関数
function validateBrackets(input: string): boolean {
  let openBracket = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === "[") {
      if (openBracket) return true; // 多重ネストエラー
      openBracket = true;
    } else if (char === "]") {
      if (!openBracket) return true; // 開き括弧がない
      openBracket = false;
    }
  }

  return openBracket; // 最後に閉じ括弧がない場合もエラー
}

function areBracketsUnbalanced(input: string): boolean {
  let openBracketsCount = 0;
  let closeBracketsCount = 0;

  for (const char of input) {
    if (char === '[') {
      openBracketsCount++;
    } else if (char === ']') {
      closeBracketsCount++;
    }
  }

  return openBracketsCount !== closeBracketsCount;
}

function splitBracketedSegments(input: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;

  while (cursor < input.length) {
    const open = input.indexOf('[', cursor);
    if (open === -1) break;
    const close = input.indexOf(']', open + 1);
    if (close === -1) break;

    if (open > cursor) {
      segments.push({ text: input.slice(cursor, open), isBracketed: false });
    }
    segments.push({ text: input.slice(open + 1, close), isBracketed: true });
    cursor = close + 1;
  }

  if (cursor < input.length) {
    segments.push({ text: input.slice(cursor), isBracketed: false });
  }

  return segments;
}

function renderTextWithLinks(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  URL_PATTERN.lastIndex = 0;

  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0];
    const start = match.index ?? 0;
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }
    nodes.push(
      <a
        key={`${keyPrefix}-link-${start}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-700"
      >
        {url}
      </a>
    );
    lastIndex = start + url.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

const PostTextWithBold = ({ postText, isValidateBrackets, isMask }: { postText: string, isValidateBrackets: boolean, isMask: string | null }) => {
  let processedText = postText;

  // 括弧のバリデーションをチェックし、エラーがあれば括弧を削除
  if (isValidateBrackets && (validateBrackets(processedText) || areBracketsUnbalanced(processedText))) {
    processedText = processedText.replace(/[\[\]]/g, "");
    console.log("Updated postText:", processedText);
  }

  const nodes: ReactNode[] = [];
  const segments = splitBracketedSegments(processedText);

  segments.forEach((segment, index) => {
    const keyPrefix = `seg-${index}`;
    if (segment.isBracketed) {
      if (isMask) {
        const maskLength = Math.min(segment.text.length, 35);
        nodes.push('○'.repeat(maskLength));
      } else {
        nodes.push(
          <strong key={keyPrefix}>
            {renderTextWithLinks(segment.text, keyPrefix)}
          </strong>
        );
      }
      return;
    }

    nodes.push(...renderTextWithLinks(segment.text, keyPrefix));
  });

  return (
    <div className="whitespace-pre-wrap">
      {nodes}
    </div>
  );
};

export default PostTextWithBold;
