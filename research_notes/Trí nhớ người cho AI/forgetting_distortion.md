# Quên và méo mó trí nhớ ở người (forgetting & distortion)

**Quy ước mức kiểm chứng** (ghi sau mỗi ý):
- `[toàn văn]` = đã đọc số liệu trực tiếp trong bài gốc
- `[tóm tắt]` = chỉ đọc abstract của bài gốc
- `[thứ cấp]` = lấy từ kết quả tìm kiếm hoặc bài khác trích lại, chưa mở bài gốc
- `[tự tính]` = phép tính của người viết ghi chú này

**Mức bằng chứng:** VỮNG (lặp lại nhiều lần hoặc có meta-analysis) / TRANH CÃI / SUY ĐOÁN. Đây là đánh giá của người viết ghi chú, dựa trên các nguồn đã dẫn.

**Thuật ngữ:** *retention interval* = khoảng chờ từ lúc học tới lúc kiểm tra. *Savings* = phần công sức tiết kiệm được khi học lại. *g*, *d* = độ lớn hiệu ứng (khoảng 0,2 nhỏ; 0,5 vừa; 0,8 lớn). *CI* = khoảng tin cậy.

## 1. Đường quên có hình dạng gì? Giãn cách, lặp lại và giấc ngủ thay đổi nó ra sao?

### Takeaway
Quên nhanh lúc đầu rồi chậm dần; điều này VỮNG. Công thức chính xác (power, logarithmic, exponential-power hay linear) còn TRANH CÃI và phụ thuộc loại nội dung. Giãn cách và tự nhớ lại làm trí nhớ bền hơn rõ rệt; lợi ích của ngủ có thật nhưng nhỏ hơn cách nói phổ thông.

### Cited Findings

**Đường quên Ebbinghaus và bản lặp lại** `[toàn văn]` — [Murre & Dros 2015, PLOS ONE](https://pmc.ncbi.nlm.nih.gov/articles/PMC4492928)

| Khoảng chờ | Ebbinghaus | Mack | Seitz | Dros (2015) | Trung bình 4 người `[tự tính]` |
|---|---|---|---|---|---|
| 20 phút | 0,582 | 0,544 | 0,442 | 0,472 | 0,51 |
| 1 giờ | 0,442 | 0,432 | 0,325 | 0,373 | 0,39 |
| 9 giờ | 0,358 | 0,285 | 0,270 | 0,276 | 0,30 |
| 1 ngày | 0,337 | 0,316 | 0,270 | 0,317 | 0,31 |
| 2 ngày | 0,278 | 0,365 | 0,286 | 0,230 | 0,29 |
| 6 ngày | 0,254 | 0,309 | 0,205 | 0,168 | 0,23 |
| 31 ngày | 0,211 | 0,258 | 0,201 | 0,041 | 0,18 |

- Đây là *savings* khi học lại âm tiết vô nghĩa, **không phải** "% còn nhớ". Mỗi cột chỉ là một người; bản lặp lại 2015 cũng chỉ có một người (chính là đồng tác giả). — [Murre & Dros 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4492928)
- Đường cong không trơn hẳn: có vẻ nhích lên ở mốc 24 giờ. Tác giả gợi ý giấc ngủ có thể góp phần nhưng nói cần kiểm tra trực tiếp. — [Murre & Dros 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4492928)
- Trong bài này các công thức khớp gần ngang nhau (R² trung bình: power 0,987; tổng hai exponential 0,996), chênh lệch AIC dưới ngưỡng có ý nghĩa. — [Murre & Dros 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4492928)
- Anderson & Schooler khớp dữ liệu Ebbinghaus bằng P = 47,56·T^(−0,126), R² = 0,978 (T tính bằng giờ). `[toàn văn]` — [Anderson & Schooler 1991](https://dyurovsky.github.io/learning-humans-machines/class/13-class/papers/anderson1991.pdf)

**Power hay hàm khác: TRANH CÃI**
- Tổng hợp 256 bài, 916 bộ dữ liệu: exponential-power, logarithmic và linear khớp tốt nhất với nhiều dữ liệu nhất; hàm power lại là hàm tốt nhất **ít nhất**. Đáng kể số bộ dữ liệu cho thấy trí nhớ ổn định hoặc tăng. `[toàn văn, một phần]` — [Radvansky, Parra & Doolen 2024](https://link.springer.com/content/pdf/10.3758/s13423-024-02514-3.pdf)
- Nội dung phức tạp (truyện, sự kiện) nghiêng về quên tuyến tính; nội dung đơn giản nghiêng về power (độ phức tạp trung bình 4,5 so với 2,9 trên thang 7). `[toàn văn]` — [Radvansky và cs. 2024](https://link.springer.com/content/pdf/10.3758/s13423-024-02514-3.pdf)
- Đề xuất thay thế: không có một hàm liên tục duy nhất mà có các pha: dưới 1 phút, tới 12 giờ, khoảng một tuần tiếp theo, và lâu hơn. `[tóm tắt]` — [Radvansky và cs. 2022](https://doi.org/10.1037/xlm0001110)
- Phản biện: Wixted (2022) cho rằng quên tuyến tính có thể là hệ quả của thang đo. `[thứ cấp]` — [trích trong Radvansky và cs. 2024](https://link.springer.com/content/pdf/10.3758/s13423-024-02514-3.pdf)
- Lấy trung bình nhiều đường exponential có thể tạo ra đường power giả. `[thứ cấp]` — [Anderson & Tweney 1997](https://link.springer.com/content/pdf/10.3758/BF03211315.pdf)

**Học kỹ hơn có làm quên chậm hơn không? TRANH CÃI**
- Bốn thí nghiệm (câu, học 2/4/6 lần): học nhiều hơn nâng điểm khởi đầu nhưng **tốc độ quên không đổi** (các đường song song). `[tóm tắt]` — [Rivera-Lares và cs. 2022](https://doi.org/10.3758/s13421-021-01271-1)
- Kết quả tương tự ở người trẻ và người già, và với chuỗi âm thanh. `[tóm tắt]` — [2023](https://doi.org/10.1177/17470218221128780), [2025](https://doi.org/10.3758/s13421-024-01597-6)
- Ngược lại, có thí nghiệm thấy học kỹ hơn (kèm tự nhớ lại) làm đường quên thẳng hơn. `[tóm tắt]` — [Fisher & Radvansky 2022](https://doi.org/10.1177/17470218211056464)

**Giãn cách (spacing): VỮNG**
- Meta-analysis nền tảng: 839 phép đo, 317 thí nghiệm, 184 bài; khoảng giãn tốt nhất tăng theo thời gian cần nhớ. `[tóm tắt]` — [Cepeda và cs. 2006](https://pubmed.ncbi.nlm.nih.gov/16719566/)
- Hơn 1.350 người, giãn tới 3,5 tháng, kiểm tra sau tới 1 năm: khi tăng khoảng giãn, điểm **tăng rồi giảm dần** (chữ U ngược). Khoảng giãn tối ưu bằng khoảng 20–40% nếu cần nhớ 1 tuần, giảm còn khoảng 5–10% nếu cần nhớ 1 năm. `[tóm tắt]` — [Cepeda và cs. 2008](https://doi.org/10.1111/j.1467-9280.2008.02209.x)

**Tự nhớ lại (testing effect): VỮNG về hướng, đang bị xét lại về độ lớn**
- Meta-analysis 61 nghiên cứu: tự nhớ lại hơn đọc lại 0,50 SD; có phản hồi 0,73, không phản hồi 0,39. `[thứ cấp]` — [Rowland 2014](https://www.researchgate.net/publication/264988491_The_Effect_of_Testing_Versus_Restudy_on_Retention_A_Meta-Analytic_Review_of_the_Testing_Effect)
- Phân tích 2026: 66% các "testing effect" với free recall trộn lẫn hai hiệu ứng khác nhau, và các nghiên cứu trộn lẫn cho hiệu ứng lớn hơn. `[tóm tắt]` — [Gereau & Mulligan 2026](https://doi.org/10.1037/xlm0001634)

**Giấc ngủ và nghỉ ngơi**
- Mất ngủ trọn đêm **sau** khi học: g = 0,277 [0,177; 0,377]. **Trước** khi học: g = 0,621 [0,473; 0,769]. Cả hai có dấu hiệu publication bias, và đa số nghiên cứu thiếu cỡ mẫu. `[tóm tắt]` — [Newbury và cs. 2021](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8893218/)
- Ngủ có bảo vệ trí nhớ khỏi nhiễu? TRANH CÃI:
  - Không lặp lại được với N = 97 (tương tác ηp² = 0,004). `[toàn văn]` — [Bailes và cs. 2020](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0220419)
  - Lặp lại thành công: khi có nhiễu, nhóm ngủ nhớ 78,17%, nhóm thức 53,50% (d = 1,28); khi không có nhiễu 97,00% so với 94,67%. `[toàn văn, một phần]` — [Abel và cs. 2023](https://link.springer.com/content/pdf/10.3758/s13423-023-02264-8.pdf)
- Nghỉ yên tĩnh lúc thức ngay sau khi học: gộp g = 0,34 [0,26; 0,43] (142 effect size, 51 nghiên cứu). Người trưởng thành trẻ chỉ g = 0,20, người lớn tuổi 0,57, bệnh nhân amnesia 1,18 (nhóm bệnh nhân có dấu hiệu publication bias). `[toàn văn, một phần]` — [Parra, Zhang & Radvansky 2026](https://link.springer.com/content/pdf/10.3758/s13423-025-02778-3.pdf)
- Meta-analysis khác: g = 0,448, còn g = 0,270 sau 7 ngày. `[tóm tắt]` — [Weng và cs. 2025](https://doi.org/10.3758/s13423-025-02665-x)

### Inferences
- `[tự tính]` Khớp power trên bảng trên cho số mũ khoảng −0,13 (Ebbinghaus), −0,08 (Mack), −0,09 (Seitz), −0,26 (Dros); trung bình bốn người khoảng −0,12. Exponential một thành phần khớp kém ở ba người đầu (R² 0,26–0,37) nhưng lại hơn power ở Dros (0,74 so với 0,61). Khớp trên thang log, chỉ 7 điểm mỗi người.
- Với AI: nên chấm **hình dạng** (mất nhanh rồi chậm dần) thay vì ép đúng một công thức. Exponential đơn với một hằng số thời gian là lựa chọn kém cho nội dung đơn giản.
- Nên cho nội dung có cấu trúc (câu chuyện) quên theo đường khác với dữ kiện rời.

### Gaps
- Chưa xác minh được mức cải thiện recall (%) ở từng khoảng giãn trong Cepeda 2008 vì không tải được toàn văn.
- Chưa lấy được số bộ dữ liệu chính xác cho từng hàm trong Radvansky 2024.
- Permastore (kiến thức ngoại ngữ giữ hàng chục năm, Bahrick 1984) chỉ thấy qua nguồn thứ cấp, không đưa số.

## 2. Vì sao quên: decay, interference, retrieval failure hay quên chủ động? Mất kho hay mất đường vào?

### Takeaway
Không có một nguyên nhân duy nhất. Ở người, bằng chứng cho interference và cho việc thiếu gợi nhớ mạnh hơn bằng chứng cho decay thuần. Nhiều trường hợp "quên" là mất đường truy cập, nhưng chưa ai chứng minh được rằng mọi thứ đã quên vẫn còn trong kho.

### Cited Findings

**Interference (thông tin khác chen vào)**
- Tổng quan kinh điển: quên thường ngày chủ yếu do hoạt động trí óc và việc tạo ký ức mới làm nhiễu ký ức chưa củng cố, **kể cả khi nội dung không giống nhau**. `[tóm tắt]` — [Wixted 2004, Annual Review of Psychology](https://doi.org/10.1146/annurev.psych.55.090902.141555)
- Ở 10 bệnh nhân amnesia nặng, khoảng chờ 10 phút lấp bằng việc nghe nốt nhạc (không liên quan nội dung) làm giảm rõ khả năng giữ đoạn văn; một số bệnh nhân giữ được lâu hơn hẳn nếu không bị nhiễu. `[tóm tắt]` — [Dewar và cs. 2010](https://pmc.ncbi.nlm.nih.gov/articles/PMC2864945/)

**Decay (phai theo thời gian): TRANH CÃI**
- Chống decay ở trí nhớ ngắn hạn. `[tóm tắt]` — [Lewandowsky, Oberauer & Brown 2009](https://doi.org/10.1016/j.tics.2008.12.003)
- Decay "vẫn gây tranh cãi như những năm 1950–60". `[tóm tắt]` — [Ricker, Vergauwe & Cowan 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4241183/)
- Ủng hộ decay: đề xuất một quá trình phai có điều tiết, chủ yếu khi ngủ, xoá ký ức có chọn lọc; ở hippocampus decay gây phần lớn việc quên. Đây là giả thuyết, dựa nhiều vào sinh học thần kinh. `[tóm tắt]` — [Hardt, Nader & Nadel 2013](https://doi.org/10.1016/j.tics.2013.01.001)

**Retrieval failure (còn nhưng không gọi ra được)**
- Phân biệt *availability* (có dấu vết) và *accessibility* (gọi ra được lúc này): đưa tên nhóm từ làm gợi ý khiến người ta nhớ thêm, chủ yếu do nhớ ra thêm **nhóm**, không phải thêm từ trong mỗi nhóm. `[thứ cấp]` — [Tulving & Pearlstone 1966](https://www.rotman-baycrest.on.ca/files/publicationmodule/@random45f5724eba2f8/_16AvailabilityAccessibilityInformationMemoryWords76_19448340de45d29b.pdf)
- Meta-analysis: hiệu ứng bối cảnh môi trường (nhớ tốt hơn ở nơi đã học) là có thật, nhưng giảm khi có gợi ý khác mạnh hơn. `[tóm tắt]` — [Smith & Vela 2001](https://doi.org/10.3758/bf03196157)

**Mất kho hay mất đường vào: bằng chứng ĐỘNG VẬT (chuột)**
- Engram cell (nhóm neuron mang ký ức) vẫn gọi ra ký ức khi được kích bằng ánh sáng, dù chuột đã bị gây amnesia. `[tóm tắt]` — [Ryan và cs. 2015, Science](https://doi.org/10.1126/science.aaa5542)
- Giả thuyết từ đó: mọi dạng quên đều là chuyển engram từ "truy cập được" sang "không truy cập được", và tốc độ quên do môi trường điều chỉnh. `[tóm tắt]` — [Ryan & Frankland 2022, Nature Reviews Neuroscience](https://doi.org/10.1038/s41583-021-00548-3)

**Quên chủ động ở người**
- *Retrieval-induced forgetting* (nhớ lại A làm B cùng nhóm khó nhớ hơn), hiện tượng VỮNG: g = 0,35 [0,32; 0,38], khoảng 9 điểm % recall. Khi kiểm soát thứ tự trả lời chỉ còn g khoảng 0,22 và khoảng 5 điểm %. Nội dung liên kết chặt với nhau: gần như không có (g = 0,01). `[toàn văn]` — [Murayama và cs. 2014](https://centaur.reading.ac.uk/37052/1/Murayama%20et%20al_2014_PB.pdf)
- Cơ chế (inhibition hay cạnh tranh) TRANH CÃI: kết quả phần lớn ủng hộ inhibition nhưng có bằng chứng trái chiều. `[tóm tắt]` — [Murayama và cs. 2014](https://www.pubmed.gov/25180807/)
- *Cố tình không nghĩ tới* (Think/No-Think), TRANH CÃI:
  - Lặp lại đăng ký trước, N = 150, online: không có hiệu ứng (d = 0,03 và 0,06). `[tóm tắt]` — [Wiechert và cs. 2023](https://doi.org/10.1080/09658211.2023.2208791)
  - Hai lần lặp lại 2025: có ở phòng lab, không có online. `[tóm tắt]` — [Wessel và cs. 2025](https://doi.org/10.1080/09658211.2024.2412025)
  - Biến thể dùng cảnh khó chịu: g = 0,30 [0,08; 0,53], nhưng prediction interval −0,24 tới 0,84. `[tóm tắt, preprint]` — [Meyer & Benoit 2023](https://doi.org/10.31234/osf.io/njbc8)

### Inferences
- Thiết kế AI hợp lý: tách **độ mạnh truy cập** khỏi **sự tồn tại của dấu vết**. Mục "đã quên" vẫn có thể hiện lại khi gợi ý đủ khớp.
- Quên nên phụ thuộc vào lượng thông tin mới và mức cạnh tranh, không chỉ đồng hồ. "Rảnh" thì quên chậm, "bận" thì quên nhanh.
- Không nên đặt tính năng "cố tình quên" lên Think/No-Think, vì bằng chứng yếu.

### Gaps
- Không có cách trực tiếp để chứng minh ở người rằng một ký ức đã bị xoá hẳn: nhớ không ra luôn có thể là do thiếu gợi ý.
- Không lấy được con số gốc của Tulving & Pearlstone.

## 3. Quên có ích theo nghĩa nào?

### Takeaway
Lập luận mạnh nhất: khả năng gọi ra một ký ức khớp với xác suất ta sẽ cần nó. Ý "quên giúp khái quát hoá" hợp lý và có cơ sở tính toán, nhưng bằng chứng trực tiếp ở người mỏng hơn.

### Cited Findings
- *Rational analysis*: trong tiêu đề New York Times (730 ngày), lời cha mẹ nói với trẻ, và email, xác suất một mục xuất hiện lại phụ thuộc vào tần suất, độ gần đây và kiểu lặp, theo các quy luật giống trí nhớ người. `[toàn văn, một phần]` — [Anderson & Schooler 1991](https://dyurovsky.github.io/learning-humans-machines/class/13-class/papers/anderson1991.pdf)
- Mô hình của họ: mỗi lần tiếp xúc để lại một dấu vết phai theo hàm power; độ mạnh tổng bằng tổng các dấu vết; số mũ phai phụ thuộc khoảng cách từ lần trước. Mô hình được dùng để tái tạo cả hiệu ứng giãn cách. `[toàn văn, một phần]` — [Anderson & Schooler 1991](https://dyurovsky.github.io/learning-humans-machines/class/13-class/papers/anderson1991.pdf)
- Quan điểm lý thuyết: mục tiêu của trí nhớ là ra quyết định tốt, không phải lưu trữ trung thực. Quên (1) giảm ảnh hưởng thông tin lỗi thời, (2) tránh overfitting (học vẹt chi tiết), giúp khái quát. `[tóm tắt; dựa trên sinh học thần kinh và mô hình tính toán]` — [Richards & Frankland 2017, Neuron](https://doi.org/10.1016/j.neuron.2017.04.037)

### Inferences
- Đây là cầu nối dễ dùng nhất cho kỹ sư: độ mạnh của một mục có thể tính từ tần suất, độ gần đây và khoảng giãn, không cần luật "xoá sau N ngày".
- Quên có ích **về mặt thống kê**, không phải mỗi lần quên đều có ích.

### Gaps
- Không tìm thấy bản lặp lại độc lập, có hệ thống của phân tích môi trường năm 1991.
- Không tìm thấy meta-analysis ở người cho luận điểm "quên giúp khái quát hoá". Xếp là giả thuyết có cơ sở, chưa phải kết luận.

## 4. Trí nhớ méo mó thế nào: false memory, gist, schema, misinformation, serial position, source confusion

### Takeaway
Méo mó là sản phẩm của chính cơ chế tái dựng ký ức. DRM, serial position và misinformation là các hiệu ứng VỮNG. Tỉ lệ "cấy" ký ức giả cả một sự kiện thì TRANH CÃI gay gắt: từ 4% tới 35% **trên cùng một bộ dữ liệu**, tuỳ định nghĩa. Mặt khác, chi tiết tự nhớ ra từ trải nghiệm thật thường rất chính xác.

### Cited Findings

**DRM (học "giường, mệt, mơ…" rồi "nhớ" cả từ "ngủ" không hề có): VỮNG**
- Chuẩn 36 danh sách: nhớ nhầm từ mồi 40% ở free recall, gần bằng từ thật ở giữa danh sách (48% theo lời văn). Recognition nhầm 66%, ngang từ thật ở vị trí 8 và 10 (63%, 65%). Dao động rất lớn: recall 10–65%, recognition 27–84%. `[toàn văn]` — [Stadler, Roediger & McDermott 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf)
- Trong thí nghiệm 2 của Roediger & McDermott 1995, người ta nói "tôi nhớ rõ" với từ giả (0,48) nhiều ngang từ thật (0,49). `[thứ cấp, trích trong Stadler 1999]` — [Stadler và cs. 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf)
- 55 danh sách, recall giả từ 0,01 tới 0,65. Yếu tố dự báo mạnh nhất là độ liên tưởng từ các từ đã học tới từ mồi (r = +0,73); danh sách càng dễ nhớ thì càng ít nhớ nhầm (r = −0,43). `[tóm tắt]` — [Roediger và cs. 2001](https://doi.org/10.3758/bf03196177)
- Theo thời gian (40 bài): từ mồi **bền hơn** từ thật; sau 1 ngày tới 2 tháng, từ mồi thường được recall nhiều hơn từ thật. Kết quả với recognition không nhất quán. `[toàn văn, một phần]` — [Coburn và cs. 2021](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2021.718818/full)
- Người lớn tuổi nhớ nhầm nhiều hơn người trẻ (150 bài, 414 effect size). `[thứ cấp]` — [Huan và cs. 2026](https://openaccess.city.ac.uk/id/eprint/36330/1/Huan-Otgaar-Howe%20et%20al%20Aging%20FM%20Meta-analysis%20Article%20Psychology%20and%20Aging%20In%20Press.pdf)
- Ngủ không có hiệu ứng chung lên ký ức đúng hay giả trong DRM; tuỳ độ dài danh sách và kiểu test. `[tóm tắt]` — [Newbury & Monaghan 2019](https://doi.org/10.3758/s13423-018-1528-4)

**Serial position (đầu và cuối danh sách nhớ tốt hơn): VỮNG**
- Xác suất free recall ngay, theo vị trí 1→15: 0,85 0,74 0,62 0,53 0,46 0,48 0,45 0,47 0,46 0,46 0,50 0,61 0,70 0,80 0,93. `[toàn văn]` — [Stadler và cs. 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf)
- Chèn việc khác trước khi nhớ lại thì phần cuối (recency) giảm mạnh, phần đầu (primacy) hầu như giữ nguyên. `[thứ cấp]` — [tổng quan mô hình trí nhớ](https://arxiv.org/pdf/2201.01796)

**Contiguity (nhớ ra một thứ thì dễ nhớ tiếp thứ xảy ra ngay cạnh): VỮNG**
- Bài tổng quan nêu 34 phát hiện chuẩn để kiểm tra mô hình. Hiệu ứng có ở nhiều loại bài và nhiều thang thời gian, từ phút tới năm. `[tóm tắt]` — [Healey, Long & Kahana 2019](https://doi.org/10.3758/s13423-018-1537-3)
- Có hướng: bước tới dễ hơn bước lùi. 96–100% trong 126 người trẻ có hiệu ứng này. `[toàn văn, một phần]` — [Healey, Long & Kahana 2019](https://cbcc.psy.msu.edu/papers/HealLongKaha19.pdf)

**Schema và gist (nhớ ý chính, tự điền theo hiểu biết sẵn)**
- Thí nghiệm kể lại chuyện của Bartlett (1932) từng bị cho là không lặp lại được. Bản làm sát quy trình gốc đã lặp lại được: quên theo thời gian, **tỉ lệ nội dung bị bóp méo tăng** theo khoảng chờ, và thêm ý mới sau thời gian dài. `[tóm tắt]` — [Bergman & Roediger 1999](https://doi.org/10.3758/bf03201224)
- "Visual Mandela effect": nhiều người cùng nhớ sai giống nhau ở 7/40 hình nổi tiếng (ví dụ ông Monopoly có kính một mắt). `[tóm tắt]` — [Prasad & Bainbridge 2022](https://doi.org/10.1177/09567976221108944); đã được [lặp lại đủ cả 7 hình, 2024](https://doi.org/10.31234/osf.io/3pejm)

**Misinformation (thông tin sai đến sau làm hỏng ký ức)**
- Tổng quan 30 năm: hiệu ứng ổn định, có ở nhiều nhóm người; cảnh báo chỉ giúp trong điều kiện hạn chế. `[tóm tắt]` — [Loftus 2005](https://doi.org/10.1101/lm.94705)
- Meta-analysis 25 nghiên cứu, 155 effect size: cảnh báo **sau** khi bị nhiễu giảm hiệu ứng trung bình khoảng một nửa. `[thứ cấp]` — [Blank & Launay 2014](https://researchportal.port.ac.uk/en/publications/how-to-protect-eyewitness-memory-against-the-misinformation-effec/)

**Source confusion (nhớ nội dung, nhầm nguồn)**
- Nguồn không được đọc ra như một nhãn. Não **suy đoán** nguồn từ đặc điểm của ký ức (chi tiết cảm giác, bối cảnh, độ hợp lý), nên có thể nhầm tưởng tượng với thật, nghe với thấy. `[tóm tắt]` — [Johnson 1997](https://pmc.ncbi.nlm.nih.gov/articles/PMC1692093/)

**Cấy ký ức giả về cả một sự kiện: TRANH CÃI**

| Nguồn | Tỉ lệ | Cách tính |
|---|---|---|
| [Loftus & Pickrell 1995](https://doi.org/10.1080/09658211.2023.2198263) (trích trong Murphy 2023) | 25% | Người chấm đánh giá |
| [Scoboria và cs. 2017](https://doi.org/10.1080/09658211.2016.1260747), 8 nghiên cứu, N = 423 `[tóm tắt]` | 30,4%, thêm 23% chấp nhận một phần; 46,1% ở điều kiện gợi ý mạnh nhất | Chấm theo 7 tiêu chí |
| [Murphy và cs. 2023](https://doi.org/10.1080/09658211.2023.2198263), đăng ký trước, N = 123 `[tóm tắt]` | 35% | Người chấm đánh giá |
| Cùng dữ liệu, [bản preprint 2022](https://doi.org/10.31234/osf.io/nh3zq) `[tóm tắt]` | 14% nói mình **nhớ**; thêm 52% **tin** là đã xảy ra | Tự báo cáo |
| Cùng dữ liệu, [Andrews & Brewin 2024](https://discovery.ucl.ac.uk/id/eprint/10203801/1/Applied%20Cognitive%20Psychology%20-%202024%20-%20Andrews%20-%20Lost%20in%20the%20Mall%20Interrogating%20Judgements%20of%20False%20Memory.pdf) `[toàn văn]` | 35% → 17% → 11% → 4% | Lần lượt bỏ người có thể đã lạc thật, người không nhớ việc bị lạc, người tự nói không nhớ |

- Trong nhóm bị chấm có ký ức giả, trung bình nhớ chưa tới 2 trên 6 chi tiết; không ai nhớ quá 4. `[toàn văn]` — [Andrews & Brewin 2024](https://discovery.ucl.ac.uk/id/eprint/10203801/1/Applied%20Cognitive%20Psychology%20-%202024%20-%20Andrews%20-%20Lost%20in%20the%20Mall%20Interrogating%20Judgements%20of%20False%20Memory.pdf)
- Phản biện: ký ức vốn tái dựng nên lẫn mảnh thật là điều dự kiến; dồn nhiều tiêu chí cùng lúc loại bỏ mọi ký ức "không hoàn hảo"; tỉ lệ thấp vẫn quan trọng. `[tóm tắt]` — [Wade và cs. 2025](https://doi.org/10.1002/acp.70028), [Murphy & Greene 2025](https://doi.org/10.1002/acp.70044)
- Tranh luận còn tiếp diễn cuối 2025. `[thứ cấp, chỉ thấy tiêu đề]` — [Brewin 2025](https://onlinelibrary.wiley.com/doi/abs/10.1002/acp.70108)

**Đối trọng: trí nhớ tự do thường đúng**
- Trải nghiệm thật có thể kiểm chứng, nhớ lại sau vài ngày tới vài năm: **số lượng** chi tiết giảm theo thời gian và tuổi, nhưng chi tiết được kể đúng 93–95%. Giới nghiên cứu được khảo sát đã đoán thấp hơn nhiều. `[tóm tắt]` — [Diamond, Armson & Levine 2020](https://doi.org/10.1177/0956797620954812)

### Inferences
- Hai kết quả không mâu thuẫn: free recall không bị gợi ý thì "thiếu nhiều, sai ít"; khi có mồi liên tưởng mạnh hoặc bị gợi ý sai thì lỗi tăng vọt. AI giống người nên thể hiện **cả hai**. Bịa đều đặn mọi lúc không phải là giống người.
- Lỗi giống người có cấu trúc: sai về phía ý chính và điều quen thuộc, không sai ngẫu nhiên.
- Phải tách ba mức: chấp nhận, tin, nhớ. Gộp chúng là nguồn chính của khác biệt 4% và 35%.

### Gaps
- Không tìm được một effect size gộp cho chính misinformation effect.
- Không tìm được dự án nhiều phòng lab (many-labs) riêng cho DRM.
- Chưa có số tổng hợp cho source confusion và schema.

## 5. Ký ức cảm xúc, khác biệt cá nhân và ước lượng dung lượng cho biết điều gì?

### Takeaway
Tự tin không đồng nghĩa với chính xác. Ngay cả người có trí nhớ phi thường vẫn có ký ức giả. Các ca HSAM, SDAM và amnesia cho thấy trí nhớ gồm nhiều phần tách rời được. Dung lượng dài hạn rất lớn, còn nút thắt nằm ở trí nhớ làm việc và việc truy cập.

### Cited Findings

**Flashbulb memory (nhớ mình đang ở đâu khi nghe tin 11/9)** `[toàn văn]` — [Hirst và cs. 2015](https://scan.psych.columbia.edu/papers/Hirst_et_al_2015.pdf)
- Mẫu theo dõi đủ 4 đợt: 202 người. Độ nhất quán với lời kể tuần đầu: 0,63 sau 11 tháng, thấp hơn 0,07 sau 25 tháng, rồi nhích 0,03 (không có ý nghĩa thống kê) sau 119 tháng, tức khoảng 0,56 và 0,59.
- Độ tự tin vẫn cao suốt 10 năm (trung bình các nhóm con 4,23–4,63 trên thang 5). Tương quan giữa nhất quán và tự tin ở năm thứ 10: r = 0,07 (không có ý nghĩa).
- Sau 10 năm chỉ 23,8% có không quá một chi tiết không nhất quán.
- Lỗi về hoàn cảnh cá nhân thường bị **lặp lại**; lỗi về sự kiện công khai thường được **sửa**.
- Giới hạn: "nhất quán" không hẳn là "chính xác", vì lời kể tuần đầu cũng có thể sai.
- 54 sinh viên, kiểm tra sau 1, 6 hoặc 32 tuần: ký ức 11/9 và ký ức thường ngày giảm độ nhất quán **như nhau**; chỉ cảm giác sống động và niềm tin rằng mình nhớ đúng là không giảm ở ký ức 11/9. `[tóm tắt]` — [Talarico & Rubin 2003](https://doi.org/10.1111/1467-9280.02453)

**Cảm xúc nhân với thời gian**
- Meta-analysis (48 nghiên cứu, N = 3.143): sau 2 phút, kích thích thấp nhớ **tốt hơn** (d = −0,459); sau 20 phút gần bằng nhau (0,106); sau 45 phút, 1 ngày và lâu hơn, kích thích cao nhớ tốt hơn (0,753; 0,219; 0,472). `[tóm tắt; bài cũ, không thấy nêu kiểm tra publication bias]` — [Park 2005](https://doi.org/10.2466/pr0.97.2.339-355)
- Cảm xúc tiêu cực không bảo vệ khỏi ký ức giả: ở DRM recognition còn tăng nhầm (d = 0,23 meta; 0,35 bản lặp lại); ở recall thì không nhất quán (−0,18; 0,03). `[tóm tắt]` — [Wiechert và cs. 2024](https://doi.org/10.1037/xge0001527)

**HSAM (nhớ gần như mọi ngày trong đời)**
- Sau 1 tuần, HSAM và người thường nhớ số sự kiện **ngang nhau**; HSAM chỉ vượt trội ở mốc xa hơn (1 tháng, 1 năm, 10 năm). `[tóm tắt]` — [LePort và cs. 2016](https://doi.org/10.3389/fpsyg.2015.02017)
- 11 người HSAM: ngang người thường ở phần lớn bài test trí nhớ phòng lab. `[tóm tắt]` — [LePort và cs. 2012](https://doi.org/10.1016/j.nlm.2012.05.002)
- 20 HSAM và 38 đối chứng: vẫn mắc ký ức giả ở DRM và đoạn phim không tồn tại; ở misinformation còn nhầm **nhiều hơn**. `[tóm tắt; cỡ mẫu từ nguồn thứ cấp]` — [Patihis và cs. 2013, PNAS](https://doi.org/10.1073/pnas.1314373110)

**SDAM (không sống lại được ký ức đời mình)**
- Ba người khoẻ mạnh, sống bình thường, nhưng suốt đời không tái hiện được trải nghiệm cá nhân; các chức năng nhận thức khác bình thường. `[tóm tắt]` — [Palombo và cs. 2015](https://doi.org/10.1016/j.neuropsychologia.2015.04.012)
- Trong một bài nhớ hình, nhóm SDAM đạt điểm ngang nhóm thường nhưng dựa vào **ý nghĩa** thay vì chi tiết thị giác. `[tóm tắt]` — [Bone và cs. 2025](https://doi.org/10.1162/jocn_a_02317)

**Amnesia**
- Chín ca cắt thuỳ thái dương trong hai bên: tổn thương tới hippocampus gây mất trí nhớ gần đây kéo dài; mức độ nặng theo phạm vi cắt. `[tóm tắt]` — [Scoville & Milner 1957](https://doi.org/10.1176/jnp.12.1.103)
- Ở người thường, tốc độ gọi tên tranh đã gặp vẫn được lợi ổn định qua 6 tuần trong khi recognition giảm. Đây là dấu hiệu trí nhớ ngầm và trí nhớ tường minh quên khác nhau. `[tóm tắt]` — [Mitchell & Brown 1988](https://doi.org/10.1037//0278-7393.14.2.213)

**Dung lượng**
- Trí nhớ làm việc: khoảng 3–5 cụm (chunk), không phải 7. `[tóm tắt]` — [Cowan 2001](https://doi.org/10.1017/s0140525x01003922)
- Hình ảnh: xem 2.500 vật trong 5,5 giờ, sau đó chọn đúng 92% (khác loại), 88% (cùng loại), 87% (cùng vật, khác trạng thái). Đây là chọn 1 trong 2, đoán bừa đã được 50%. `[tóm tắt]` — [Brady và cs. 2008, PNAS](https://pmc.ncbi.nlm.nih.gov/articles/PMC2533687)
- 10.000 ảnh: recognition khoảng 83%. `[thứ cấp]` — [Standing 1973, trích trong tổng quan](https://pmc.ncbi.nlm.nih.gov/articles/PMC3405498)
- Ngôn ngữ: khoảng 12,5 triệu bit (khoảng 1,5 MB). `[tóm tắt, ước lượng]` — [Mollica & Piantadosi 2019](https://doi.org/10.1098/rsos.181393)
- Từ vựng: người Mỹ 20 tuổi biết khoảng 42.000 lemma (từ gốc). `[tóm tắt]` — [Brysbaert và cs. 2016](https://doi.org/10.3389/fpsyg.2016.01116)
- Synapse (ĐỘNG VẬT, mô hippocampus): ít nhất 26 mức độ mạnh, khoảng 4,7 bit mỗi synapse. `[tóm tắt]` — [Bartol và cs. 2015](https://doi.org/10.7554/elife.10778)

### Inferences
- HSAM gợi ý lưu ban đầu và giữ lâu là hai khâu tách được: AI nên có tham số riêng cho từng khâu.
- Nên lưu **độ tự tin** tách khỏi **độ đúng**. Hai thứ lệch nhau nhiều nhất ở ký ức được kể đi kể lại.
- Không nên nhân số synapse với 4,7 bit để ra "dung lượng não theo GB": đó là suy đoán, vì ký ức phân tán và chồng lấn.

### Gaps
- HSAM và SDAM có mẫu rất nhỏ; SDAM còn dựa nhiều vào tự báo cáo.
- Không có ước lượng tin cậy về tổng dung lượng trí nhớ dài hạn của người.

## 6. Dấu hiệu đo được nào là bài test "giống người" tốt nhất?

### Takeaway
Không có một con số nào đủ. Nên dùng một **bộ dấu hiệu**: đường quên, giãn cách, nhiễu, gợi nhớ, serial position, contiguity, DRM và lệch tự tin. Hệ thống phải đúng cả ở chỗ người nhớ tốt lẫn chỗ người sai.

### Cited Findings
Số mục tiêu lấy từ các nguồn đã dẫn ở mục 1–5.

**Nhóm A: nên làm trước (bằng chứng vững, dễ đo)**

| # | Dấu hiệu | Mục tiêu tham khảo | Nguồn |
|---|---|---|---|
| 1 | Quên nhanh rồi chậm dần | Savings khoảng 0,5 (20 phút) → 0,3 (1 ngày) → 0,2 (31 ngày) với nội dung vô nghĩa | [Murre & Dros 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4492928) |
| 2 | Giãn cách dạng chữ U ngược, đỉnh dịch theo thời gian cần nhớ | Tối ưu 20–40% ở 1 tuần; 5–10% ở 1 năm | [Cepeda 2008](https://doi.org/10.1111/j.1467-9280.2008.02209.x) |
| 3 | Serial position | 0,85 đầu; khoảng 0,46 giữa; 0,93 cuối (15 từ, nhớ ngay); trì hoãn có việc xen vào thì mất phần cuối | [Stadler 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf) |
| 4 | DRM | Recall mồi khoảng 40% (10–65%), recognition khoảng 66% (27–84%); mồi bền hơn từ thật | [Stadler 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf), [Coburn 2021](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2021.718818/full) |
| 5 | Contiguity | Bước gần dễ hơn bước xa; tới dễ hơn lùi | [Healey 2019](https://doi.org/10.3758/s13423-018-1537-3) |
| 6 | Tự nhớ lại hơn đọc lại | Khoảng 0,5 SD, có thể bị thổi phồng | [Rowland 2014](https://www.researchgate.net/publication/264988491_The_Effect_of_Testing_Versus_Restudy_on_Retention_A_Meta-Analytic_Review_of_the_Testing_Effect), [Gereau 2026](https://doi.org/10.1037/xlm0001634) |

**Nhóm B: rất đặc trưng nhưng khó đo hơn**

| # | Dấu hiệu | Mục tiêu tham khảo | Nguồn |
|---|---|---|---|
| 7 | Nhớ A làm yếu B cùng nhóm | 5–9 điểm %; gần 0 nếu A và B gắn chặt | [Murayama 2014](https://centaur.reading.ac.uk/37052/1/Murayama%20et%20al_2014_PB.pdf) |
| 8 | Tự tin cao dù sai | Nhất quán khoảng 0,6, tự tin trên 4/5, tương quan gần 0 (ký ức flashbulb) | [Hirst 2015](https://scan.psych.columbia.edu/papers/Hirst_et_al_2015.pdf) |
| 9 | Kể tự do: thiếu nhiều, sai ít | Chi tiết kể ra đúng 93–95%, số lượng giảm theo thời gian | [Diamond 2020](https://doi.org/10.1177/0956797620954812) |
| 10 | Kể lại chuyện nhiều lần | Tỉ lệ bóp méo tăng theo khoảng chờ | [Bergman & Roediger 1999](https://doi.org/10.3758/bf03201224) |
| 11 | Việc xen vào làm quên nhanh hơn nghỉ | g khoảng 0,2 (người trẻ) tới 0,6 (lớn tuổi) | [Parra 2026](https://link.springer.com/content/pdf/10.3758/s13423-025-02778-3.pdf) |

**Nhóm C: không nên dùng làm chuẩn lúc này (tranh cãi)**
- Tỉ lệ cấy ký ức giả (4–35% tuỳ định nghĩa) — [Andrews & Brewin 2024](https://discovery.ucl.ac.uk/id/eprint/10203801/1/Applied%20Cognitive%20Psychology%20-%202024%20-%20Andrews%20-%20Lost%20in%20the%20Mall%20Interrogating%20Judgements%20of%20False%20Memory.pdf)
- Think/No-Think — [Wiechert 2023](https://doi.org/10.1080/09658211.2023.2208791)
- "Ngủ bảo vệ khỏi nhiễu" — [Bailes 2020](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0220419) trái với [Abel 2023](https://link.springer.com/content/pdf/10.3758/s13423-023-02264-8.pdf)
- Một công thức quên duy nhất — [Radvansky 2024](https://link.springer.com/content/pdf/10.3758/s13423-024-02514-3.pdf)

### Inferences
- **Bài test phân biệt tốt nhất là bài kết hợp:** một kho dữ liệu cộng luật "điểm giảm dần theo thời gian" có thể qua #1, nhưng khó qua đồng thời #2, #4, #5 và #7. Bốn cái này đòi hỏi các ký ức **tương tác** với nhau.
- Nên chấm hướng và hình dạng trước, độ lớn sau. Số phòng lab phụ thuộc nội dung, cỡ danh sách và kiểu test.
- Nên có **test âm tính**: nội dung không liên quan phải ít bị nhớ nhầm. Trong thí nghiệm đầu của Roediger & McDermott, từ mồi không liên quan chỉ bị nhận nhầm 0,02 so với 0,84 của từ mồi liên quan (trích trong [Stadler 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf)). Thiếu test này thì một hệ thống hay bịa cũng "đạt" DRM.
- Nếu dùng mô hình ngôn ngữ, danh sách DRM và Ebbinghaus nổi tiếng có thể đã nằm trong dữ liệu huấn luyện. Nên tạo danh sách mới. (Suy luận, chưa kiểm chứng.)
- Thời gian mô phỏng cần quy đổi rõ (một "ngày" của AI là gì: giờ đồng hồ hay số lượt thông tin mới?). Vì interference quan trọng, nên thử cả hai.

### Gaps
- Chưa tìm thấy bộ benchmark chuẩn được cộng đồng chấp nhận cho "trí nhớ AI giống người" trên cả 11 dấu hiệu; mảng kiến trúc AI do người khác phụ trách nên không tìm sâu.
- Đa số số liệu đến từ danh sách từ trong phòng lab, thường trên sinh viên. Ngoại suy sang trí nhớ đời thường hay hội thoại dài là chưa chắc.
