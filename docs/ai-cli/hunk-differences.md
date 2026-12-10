# Cách gom hunk: extension cũ và diff của core

> **CP13:** trang diff đã về lại webview Monaco của extension và dùng lại `calculateHunks` cũ (Myers của gói `diff`),
> nên hunk hiện ra giống hệt bản extension. Bảng dưới đây chỉ còn giá trị lịch sử (so sánh ở CP3–CP12).

Sinh bởi `scripts/ai-cli/hunk-differences.mts` (đã xoá cùng extension ở CP11, vì cần mã của nó) (Task 3.2, quyết định D5 trong
[kế hoạch](../superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md)).

- **Cũ:** `hunkCalculator.ts` của extension (Myers, gói `diff`), mỗi dòng là một *khối* (`groupId`) trước khi webview tách nhỏ thêm.
- **Core:** `linesDiffComputers.getDefault()`, thuật toán diff editor của core dùng (không bật phát hiện di chuyển).
- Mỗi ô: `dòng bắt đầu (bên cũ, từ 1) −số dòng xoá +số dòng thêm`, một dòng cho mỗi khối.
- Dù gom khác nhau, test `hunkParity.test.ts` khẳng định accept/reject từng hunk của core luôn ra đúng nội dung mới/cũ.

**Kết quả:** 24/31 case gom giống nhau.

| Case | Cũ | Core | |
|---|---|---|---|
| replace one line | 4 −1 +1 | 4 −1 +1 | giống |
| replace two separate lines | 4 −1 +1<br>61 −1 +1 | 4 −1 +1<br>61 −1 +1 | giống |
| insert a block | 21 −0 +4 | 21 −0 +4 | giống |
| delete a block | 31 −6 +0 | 31 −6 +0 | giống |
| delete a whole function | 21 −14 +0 | 19 −14 +0 | **khác** |
| add a function at the end | 174 −0 +4 | 173 −0 +4 | **khác** |
| rename across the file | 9 −1 +1<br>15 −1 +1<br>23 −1 +1<br>29 −1 +1<br>37 −1 +1<br>43 −1 +1<br>51 −1 +1<br>57 −1 +1<br>65 −1 +1<br>71 −1 +1<br>79 −1 +1<br>85 −1 +1<br>93 −1 +1<br>99 −1 +1<br>107 −1 +1<br>113 −1 +1<br>121 −1 +1<br>127 −1 +1<br>135 −1 +1<br>141 −1 +1<br>149 −1 +1<br>155 −1 +1<br>163 −1 +1<br>169 −1 +1 | 9 −1 +1<br>15 −1 +1<br>23 −1 +1<br>29 −1 +1<br>37 −1 +1<br>43 −1 +1<br>51 −1 +1<br>57 −1 +1<br>65 −1 +1<br>71 −1 +1<br>79 −1 +1<br>85 −1 +1<br>93 −1 +1<br>99 −1 +1<br>107 −1 +1<br>113 −1 +1<br>121 −1 +1<br>127 −1 +1<br>135 −1 +1<br>141 −1 +1<br>149 −1 +1<br>155 −1 +1<br>163 −1 +1<br>169 −1 +1 | giống |
| reindent a function | 9 −10 +10 | 9 −10 +10 | giống |
| change and insert in one region | 12 −1 +2 | 12 −1 +2 | giống |
| replace a region with a longer one | 41 −3 +7 | 41 −3 +7 | giống |
| replace a region with a shorter one | 41 −7 +1 | 41 −7 +1 | giống |
| move a function down | 7 −14 +0<br>55 −0 +7<br>57 −0 +7 | 5 −14 +0<br>55 −0 +14 | **khác** |
| swap two adjacent lines | 3 −1 +0<br>5 −0 +1 | 3 −0 +1<br>4 −1 +0 | **khác** |
| edit blank lines only | 5 −1 +0<br>32 −0 +1 | 5 −1 +0<br>32 −0 +1 | giống |
| duplicate a line | 12 −0 +1 | 11 −0 +1 | **khác** |
| many small edits | 11 −1 +1<br>20 −1 +1<br>29 −1 +1<br>38 −1 +1<br>47 −1 +1<br>56 −1 +1<br>65 −1 +1<br>74 −1 +1<br>83 −1 +1<br>92 −1 +1<br>101 −1 +1<br>110 −1 +1<br>119 −1 +1<br>128 −1 +1<br>137 −1 +1<br>146 −1 +1<br>155 −1 +1<br>164 −1 +1 | 11 −1 +1<br>20 −1 +1<br>29 −1 +1<br>38 −1 +1<br>47 −1 +1<br>56 −1 +1<br>65 −1 +1<br>74 −1 +1<br>83 −1 +1<br>92 −1 +1<br>101 −1 +1<br>110 −1 +1<br>119 −1 +1<br>128 −1 +1<br>137 −1 +1<br>146 −1 +1<br>155 −1 +1<br>164 −1 +1 | giống |
| rewrite a whole function | 35 −1 +1<br>37 −5 +5<br>43 −1 +1<br>45 −1 +1 | 35 −1 +1<br>37 −5 +5<br>43 −1 +1<br>45 −1 +1 | giống |
| add final newline | 175 −0 +2 | 175 −0 +2 | giống |
| remove final newline | 175 −1 +0 | 175 −1 +0 | giống |
| new file | 1 −0 +174 | 1 −1 +175 | **khác** |
| emptied file | 1 −174 +0 | 1 −175 +1 | **khác** |
| single line file changed | 1 −1 +1 | 1 −1 +1 | giống |
| insert at top | 1 −0 +3 | 1 −0 +3 | giống |
| delete at top | 1 −2 +0 | 1 −2 +0 | giống |
| trailing whitespace changes | 21 −2 +2 | 21 −2 +2 | giống |
| comment out a block | 26 −7 +7 | 26 −7 +7 | giống |
| wrap in try/catch | 13 −0 +1<br>20 −0 +3 | 13 −0 +1<br>20 −0 +3 | giống |
| identical content | — | — | giống |
| CRLF before, LF after with one edit (L01) | 4 −1 +1 | 4 −1 +1 | giống |
| CRLF both sides (L02) | 4 −1 +1 | 4 −1 +1 | giống |
| multiple regions (E02) | 8 −1 +1<br>101 −1 +1 | 8 −1 +1<br>101 −1 +1 | giống |

## Nhận xét (cần người dùng duyệt)

- **Khối trượt lên/xuống một dòng** (xoá cả hàm, thêm hàm cuối file, nhân đôi dòng): cùng số dòng, chỉ khác vị trí neo khi có dòng giống nhau ở biên (dòng trống, `}`). Nội dung hiển thị tương đương.
- **Đổi chỗ hai dòng:** cũ hiện xoá trước rồi thêm, core hiện thêm trước rồi xoá. Tương đương.
- **Di chuyển một hàm:** core gom phần thêm thành một khối (cũ tách làm hai). Core tốt hơn.
- **File mới / file bị xoá hết nội dung:** tính trên mảng dòng, `''` là một dòng rỗng nên core ra `−1 +175` thay vì `+174`. Diff editor của core (CP4) làm việc trên model nên vẫn hiện toàn bộ là dòng thêm; khi tự tính hunk từ chuỗi (accept/reject ở CP4–5) cần coi nội dung rỗng là 0 dòng, như bản cũ.
