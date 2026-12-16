import { flattenDetails } from '../details';

const FENCE = '```';

/** Blank lines carry no meaning in markdown, so runs of them are folded before comparing. */
const fold = (text: string) => text.replace(/\n{3,}/g, '\n\n').trim();

describe('flattenDetails', () => {
  it('returns text with no details or summary tags as it is', () => {
    const text = '## 結論\n\n營收成長 12%。';
    expect(flattenDetails(text)).toBe(text);
  });

  it('drops the tags and keeps the summary as a bold line above the code', () => {
    const text = `計算口徑如下。\n\n<details>\n<summary>本次彙整使用的 SQL</summary>\n\n${FENCE}sql\nSELECT 1;\n${FENCE}\n\n</details>\n\n結論。`;
    expect(fold(flattenDetails(text))).toBe(
      `計算口徑如下。\n\n**本次彙整使用的 SQL**\n\n${FENCE}sql\nSELECT 1;\n${FENCE}\n\n結論。`,
    );
  });

  it('frees a fence written right under the tags, with no blank line between', () => {
    const text = `前文\n<details>\n<summary>SQL</summary>\n${FENCE}sql\nSELECT 1;\n${FENCE}\n</details>\n後文`;
    expect(fold(flattenDetails(text))).toBe(
      `前文\n\n**SQL**\n\n${FENCE}sql\nSELECT 1;\n${FENCE}\n\n後文`,
    );
  });

  it('reads both tags on one line, attributes, and markup inside the summary', () => {
    const text = `前文\n<details open><summary><b>Python</b></summary>\n${FENCE}python\nprint(1)\n${FENCE}\n</details>`;
    expect(fold(flattenDetails(text))).toBe(
      `前文\n\n**Python**\n\n${FENCE}python\nprint(1)\n${FENCE}`,
    );
  });

  it('does not wrap a summary that is already bold again', () => {
    expect(fold(flattenDetails('<details>\n<summary>**SQL**</summary>\n內容\n</details>'))).toBe(
      '**SQL**\n\n內容',
    );
  });

  it('shows a summary still streaming, before its closing tag arrives', () => {
    expect(fold(flattenDetails('前文\n<details>\n<summary>本次彙整'))).toBe('前文\n\n**本次彙整**');
  });

  it('flattens nested details', () => {
    const text =
      '<details>\n<summary>外層</summary>\n<details>\n<summary>內層</summary>\n內容\n</details>\n</details>';
    expect(fold(flattenDetails(text))).toBe('**外層**\n\n**內層**\n\n內容');
  });

  it('leaves the tags inside fenced code alone, even an unclosed fence', () => {
    const closed = `${FENCE}html\n<details>\n<summary>例子</summary>\n</details>\n${FENCE}`;
    expect(flattenDetails(closed)).toBe(closed);
    const streaming = `${FENCE}html\n<details>\n<summary>例子</summary>`;
    expect(flattenDetails(streaming)).toBe(streaming);
  });

  it('leaves tags quoted in inline code alone', () => {
    const text = 'HTML 的 `<details>` 可以收合，搭配 `</summary>` 使用';
    expect(flattenDetails(text)).toBe(text);
  });

  it('keeps a fence that opens with tildes closed only by tildes', () => {
    const text = `<details>\n<summary>SQL</summary>\n~~~sql\n${FENCE}\n<details>\n~~~\n</details>`;
    expect(fold(flattenDetails(text))).toBe(`**SQL**\n\n~~~sql\n${FENCE}\n<details>\n~~~`);
  });
});
