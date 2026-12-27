# Trí nhớ người viết lại chính nó

Trí nhớ người không giống một cuốn sổ. Não ghi lại một phần những gì ta chú ý và xử lý, thường không cần ý định ghi. Khi gặp một gợi ý, não dựng lại ký ức từ những mảnh còn lưu, và chính lần nhớ lại đó làm ký ức thay đổi. Vì vậy, trực giác của bạn **đúng phần lớn: nhớ lại thường tự bật ra, ghi nhớ thường không cần chủ ý, và hai việc gắn chặt với nhau**. Chỗ cần sửa là chữ "đồng bộ": trong khoảng thời gian dưới một giây, bằng chứng nghiêng về việc ghi và nhớ lại cạnh tranh hoặc luân phiên nhau, dù ta cảm thấy chúng là một. Với AI, tôi đề xuất một mạng có trí nhớ nằm trong các trọng số (những con số bên trong mạng, nơi chứa điều đã học): một phần học nhanh và phai nhanh, một phần học chậm và giữ ý chính, cùng những lúc nghỉ để tự ôn. Từng mảnh của thiết kế này đã có người làm. Tôi chưa tìm thấy hệ thống nào ghép đủ các mảnh rồi so với dữ liệu quên của người. Đây là đề xuất chưa được thử, và bước đầu nên là một mô hình đồ chơi với ảnh nhỏ, chưa phải trợ lý trò chuyện.

**Về độ tin cậy.** Phần lớn nghiên cứu dưới đây chỉ được kiểm tra ở mức bản tóm tắt (abstract), chưa đọc hết toàn văn, nên có thể sót các điều kiện đi kèm. Một số con số đã được đối chiếu trong toàn văn, và một ít lấy qua bài khác trích lại; tôi ghi chú ở những chỗ quan trọng. Kết quả của các hệ AI chủ yếu do chính tác giả của chúng báo cáo. Tôi dùng ba nhãn: **vững** (lặp lại nhiều lần), **tranh cãi** (có bằng chứng đáng kể ở cả hai phía) và **suy luận thiết kế** (ý của báo cáo này, chưa ai chứng minh).

## Trực giác "tự động và đồng bộ" đúng bốn phần, cần sửa một phần

| Phần của trực giác | Kết luận | Lý do ngắn gọn |
|---|---|---|
| Nhớ lại tự xảy ra | Đúng, khá vững | Ký ức tự bật ra là chuyện thường ngày |
| Ghi nhớ không cần chủ ý | Đúng, nhưng có chọn lọc | Chú ý quan trọng hơn ý định |
| Không phải "chép rồi nhìn lại" | Đúng, khá vững | Một gợi ý nhỏ kéo cả ký ức trở lại |
| Nhớ lại cũng làm đổi ký ức | Đúng, vững về hành vi | Cơ chế sinh học bên dưới còn tranh cãi |
| Ghi và nhớ lại diễn ra cùng một lúc | Chưa được ủng hộ theo nghĩa chặt | Chúng có vẻ giành tài nguyên của nhau |

**Nhớ lại thường tự đến.** Ví dụ, một mùi quen bỗng làm bạn nhớ căn bếp của bà. Trong một nghiên cứu, 48 sinh viên đếm ký ức suốt một ngày và ghi nhận ký ức tự đến nhiều gấp ba ký ức cố tình nhớ ([Rasmussen & Berntsen 2011](https://pubmed.ncbi.nlm.nih.gov/21852157/)). Không nên coi "gấp ba" là hằng số: một khảo sát lớn hơn nhiều thấy hai loại có tần suất tương đương ([Rubin & Berntsen 2009](https://pubmed.ncbi.nlm.nih.gov/19487759/)). "Tự đến" cũng không có nghĩa là không có nguyên nhân. Trong thí nghiệm, âm thanh độc đáo gợi ra nhiều ký ức nhất, còn âm thanh lặp lại hiếm khi gợi được gì ([Berntsen và cs. 2013](https://pubmed.ncbi.nlm.nih.gov/22746701/)). Một gợi ý gắn với quá nhiều ký ức thì không gọi rõ được ký ức nào.

**Nhớ lại là dựng lại.** Hiện tượng này gọi là *pattern completion* (hoàn thiện mẫu): có một mảnh, não khôi phục phần còn lại. Khi người tham gia học các sự kiện gồm nơi chốn, người và đồ vật, chỉ cần gợi một cặp là hoạt động não ứng với mọi thành phần xuất hiện trở lại, kể cả phần không được hỏi ([Horner và cs. 2015](https://pubmed.ncbi.nlm.nih.gov/26136141/)). Ở bệnh nhân có điện cực trong não, các đợt sóng ngắn ở hồi hải mã (hippocampus, vùng não rất quan trọng để tạo ký ức mới về sự kiện) tăng lên **1–2 giây trước khi họ nói ra ký ức** ([Norman và cs. 2019](https://pubmed.ncbi.nlm.nih.gov/31416934/)). Đây có thể là lý do việc nhớ có vẻ "thần kỳ": khâu chuẩn bị chạy trước khi ta nhận ra. Mối nối với cảm giác thần kỳ là suy luận của tôi, chưa có nghiên cứu nào kiểm tra trực tiếp.

**Chỗ cần sửa là "đồng bộ".** Khi người ta nhận ra được một từ cũ, họ học kém hơn cảnh mới xuất hiện đúng lúc đó ([Huijbers và cs. 2009](https://pubmed.ncbi.nlm.nih.gov/19143473/)). Một thí nghiệm khác đo được việc cố nhớ làm gián đoạn việc ghi trong khoảng 450 mili giây, còn chiều ngược lại gần như không ảnh hưởng ([Allan & Allen 2005](https://pubmed.ncbi.nlm.nih.gov/16148220/)). Tuy vậy hai việc không loại trừ nhau: trong lúc làm bài kiểm tra trí nhớ, người ta vẫn vô tình ghi nhớ chính các mục đang được hỏi ([Stark & Okado 2003](https://pubmed.ncbi.nlm.nih.gov/12890767/)). Một giả thuyết phổ biến cho rằng nhịp não theta chia lượt cho hai việc này ([Hasselmo 2025](https://pubmed.ncbi.nlm.nih.gov/39721980/)), nhưng một nghiên cứu dùng thuốc trên 12 bệnh nhân lại cho thấy theta có thể không cần thiết để nhớ lại ([Gedankien và cs. 2026](https://pubmed.ncbi.nlm.nih.gov/43013411/)).

Cách nói sát bằng chứng nhất là **"đan xen rất nhanh và ảnh hưởng lẫn nhau"**. Cảm giác liền mạch cho biết trải nghiệm của ta ra sao, nhưng không cho biết cơ chế bên dưới. Tôi cũng không tìm thấy nghiên cứu nào đo sự cạnh tranh này đúng trong lúc ký ức *tự* bật ra, tức chính trường hợp bạn mô tả.

## Ký ức đi qua nhiều cửa, từ chú ý đến củng cố

**Cửa thứ nhất là chú ý (vững).** Bị phân tâm lúc học làm trí nhớ giảm mạnh, còn phân tâm lúc nhớ lại chỉ gây hại ít ([Craik và cs. 1996](https://pubmed.ncbi.nlm.nih.gov/8683192/)). Ý định ghi nhớ không phải điều kiện bắt buộc, nhưng cũng không vô ích: 11 thí nghiệm cho thấy nó giúp đáng kể khi mục cần nhớ nằm lẫn với mục khác ([Popov & Dames 2023](https://pubmed.ncbi.nlm.nih.gov/35901412/)). Trí nhớ làm việc, tức lượng thông tin giữ được trong đầu ngay lúc này, chỉ khoảng **3–5 cụm** ([Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/)). Con người "luôn tiếp nhận", nhưng qua một cửa hẹp.

**Bất ngờ không phải nút "nhớ mạnh hơn" (tranh cãi).** Có nghiên cứu thấy phần thưởng càng lệch dự đoán thì người ta nhận ra hình càng tốt ([Rouhani và cs. 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6117220/)). Nghiên cứu khác thấy bất ngờ lớn lại *làm hại* trí nhớ khi người tham gia đoán sai ([Pupillo và cs. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10226026/)). Có nơi thấy cả điều rất quen lẫn điều rất lạ đều được nhớ tốt hơn điều bình thường ([Quent và cs. 2022](https://pubmed.ncbi.nlm.nih.gov/36221196/)), nhưng mẫu hình này cũng không phải lúc nào cũng xuất hiện ([Yacoby và cs. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13773941/)). Vì vậy, luật "càng bất ngờ, ghi càng mạnh" không giống người.

**Dấu vết nằm ở đâu?** Trong não, nơi hai tế bào thần kinh nối với nhau gọi là *synapse*. Ở chuột, bằng chứng rất mạnh: làm yếu một đường nối thì ký ức sợ biến mất, làm mạnh lại thì ký ức trở về ([Nabavi và cs. 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4210354/)). Ở người chưa có thí nghiệm can thiệp tương đương. Một bài tổng quan kết luận rằng đa số nghiên cứu ủng hộ vai trò của synapse, nhưng vẫn chưa có bằng chứng dứt khoát rằng ký ức nằm ở đó ([Abraham và cs. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6606636/)). Lưu trí nhớ AI trong trọng số vì thế là lựa chọn *được sinh học gợi ý*, không phải bản sao đã được chứng minh.

**Củng cố là làm cho ký ức bền hơn sau khi học.** Một lý thuyết có ảnh hưởng lớn, *complementary learning systems* (hai hệ học bổ sung nhau), cho rằng hồi hải mã học nhanh các chi tiết, còn vỏ não học chậm để rút ra quy luật bằng cách ôn xen kẽ cũ và mới ([McClelland và cs. 1995](https://pubmed.ncbi.nlm.nih.gov/7624455/)). Ý chính này đứng khá vững. Điều còn tranh cãi là ký ức cũ có thoát hẳn khỏi hồi hải mã không: một nghiên cứu thấy bệnh nhân tổn thương vùng này vẫn kể chuyện xưa bình thường ([Kirwan và cs. 2008](https://pmc.ncbi.nlm.nih.gov/articles/PMC2268195/)), nghiên cứu khác thấy họ mất chi tiết của cả chuyện cũ lẫn mới ([Miller và cs. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC6980860/)). Hình ảnh "chép từ kho tạm sang kho chính rồi xoá kho tạm" vì thế quá đơn giản.

**Giấc ngủ có ích, nhưng không nhiều như thường nghe.** Độ lớn hiệu ứng *g* cho biết hai nhóm khác nhau bao nhiêu: khoảng 0,2 là nhỏ, 0,5 là vừa, 0,8 là lớn. Mất ngủ trọn đêm sau khi học gây hại ở mức g = 0,277, và chỉ còn **0,166** sau khi hiệu chỉnh việc các kết quả "đẹp" dễ được đăng hơn ([Newbury và cs. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8893218/)). Nghỉ yên tĩnh khi thức cũng giúp, với g = 0,20 ở người trẻ ([Parra và cs. 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC12808189/)). Một nghiên cứu 488 người từng báo cáo giấc ngủ làm tăng cả nhớ đúng lẫn nhớ sai. Sau bản đính chính tháng 11/2026, phần nhớ đúng vẫn đứng (p = 0,013), còn **phần nhớ sai không còn đứng** (p = 0,102) ([bản đính chính](https://pmc.ncbi.nlm.nih.gov/articles/PMC13750926/)). Báo cáo này do đó không dựa vào ý "ngủ sinh ra ký ức sai".

## Nhớ lại, quên và nhớ sai dùng chung một cỗ máy

**Nhớ lại làm ký ức mạnh hơn (vững về hướng).** Tổng hợp 61 nghiên cứu cho thấy tự nhớ lại tốt hơn đọc lại khoảng 0,50 độ lệch chuẩn ([Rowland 2014](https://www.researchgate.net/publication/264988491_The_Effect_of_Testing_Versus_Restudy_on_Retention_A_Meta-Analytic_Review_of_the_Testing_Effect), số lấy qua nguồn thứ cấp). Độ lớn có thể bị thổi phồng, vì 66% các hiệu ứng thuộc dạng nhớ tự do trộn lẫn hai tác động khác nhau ([Gereau & Mulligan 2026](https://doi.org/10.1037/xlm0001634)). Lợi ích này đến muộn: sau 5 phút, đọc lại vẫn hơn; sau 2 ngày hoặc 1 tuần, tự nhớ lại hơn hẳn ([Roediger & Karpicke 2006](https://pubmed.ncbi.nlm.nih.gov/16507066/)).

**Nhớ lại cũng có mặt trái.** Nhớ A có thể làm B cùng nhóm khó nhớ hơn, khoảng 5–9 điểm phần trăm, và gần như không xảy ra khi A và B gắn chặt với nhau ([Murayama và cs. 2014](https://centaur.reading.ac.uk/37052/1/Murayama%20et%20al_2014_PB.pdf), đọc toàn văn). Sai lệch cũng tích lại: khi nhớ vị trí đồ vật, người ta bị kéo về vị trí *đã nhớ ra lần trước*, không phải vị trí gốc ([Bridge & Paller 2012](https://pubmed.ncbi.nlm.nih.gov/22933797/)). Còn giả thuyết *reconsolidation* (mỗi lần nhớ lại, dấu vết cũ bị "mở khoá" rồi lưu lại) đang tranh cãi ở người. Bốn lần lặp lại trực tiếp một thí nghiệm nổi tiếng đã thất bại ([Hardwicke và cs. 2016](https://pubmed.ncbi.nlm.nih.gov/27114514/)), và một tổng quan cho rằng chưa thể kết luận dứt khoát ([Elsey và cs. 2018](https://pubmed.ncbi.nlm.nih.gov/29792441/)). Ta có thể nói chắc rằng ký ức đổi sau khi nhớ lại, chưa thể nói chắc vì sao.

**Quên diễn ra nhanh rồi chậm dần (vững).** Ebbinghaus đo *savings*, tức phần công sức tiết kiệm được khi học lại. Ví dụ, lần đầu cần 10 phút và lần sau cần 7 phút thì savings là 30%; đó **không phải** "còn nhớ 30%". Lấy trung bình bốn người trong bản lặp lại năm 2015, savings vào khoảng 0,51 sau 20 phút, 0,31 sau 1 ngày và 0,18 sau 31 ngày. Trung bình này do ghi chú nghiên cứu tự tính từ bảng số liệu, và mỗi bộ dữ liệu chỉ có một người học ([Murre & Dros 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4492928)). Công thức chính xác còn tranh cãi: khi so 916 bộ dữ liệu, không có một đường cong nào hợp với tất cả ([Radvansky và cs. 2024](https://link.springer.com/content/pdf/10.3758/s13423-024-02514-3.pdf)).

**Vì sao quên?** Ở người, bằng chứng nghiêng về hai nguyên nhân: thông tin mới chen vào ([Wixted 2004](https://doi.org/10.1146/annurev.psych.55.090902.141555)) và thiếu gợi ý phù hợp. Việc ký ức tự phai chỉ vì thời gian trôi qua thì vẫn tranh cãi ([Ricker và cs. 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4241183/)). Ở chuột, ký ức tưởng đã mất vẫn bật lại được khi kích hoạt đúng nhóm tế bào ([Ryan và cs. 2015](https://doi.org/10.1126/science.aaa5542)). Nhiều lần quên vì thế có thể là "mất đường vào", nhưng chưa ai chứng minh được mọi thứ đã quên vẫn còn đó.

**Quên có thể có ích.** Trong tiêu đề báo, lời nói với trẻ và email, xác suất một thông tin xuất hiện lại phụ thuộc vào tần suất và độ gần đây, theo quy luật giống trí nhớ người ([Anderson & Schooler 1991](https://dyurovsky.github.io/learning-humans-machines/class/13-class/papers/anderson1991.pdf)). Ý "quên giúp rút ra quy luật chung" hợp lý về lý thuyết ([Richards & Frankland 2017](https://doi.org/10.1016/j.neuron.2017.04.037)), nhưng bằng chứng trực tiếp ở người còn mỏng.

**Giãn cách làm nhớ lâu hơn (vững).** Ôn rải ra tốt hơn ôn dồn, và khoảng nghỉ tốt nhất phụ thuộc vào thời gian cần nhớ: khoảng 20–40% nếu cần nhớ 1 tuần, còn 5–10% nếu cần nhớ 1 năm ([Cepeda và cs. 2008](https://doi.org/10.1111/j.1467-9280.2008.02209.x)).

**Nhớ sai có quy luật (vững).** Hãy học dãy "giường, mệt, mơ…". Nhiều người sau đó "nhớ" cả từ "ngủ", dù từ đó không hề xuất hiện. Bài kiểm tra này gọi là **DRM**. Trong bộ 36 danh sách chuẩn, từ không có thật được nhớ ra trung bình 40% số lần, nhưng dao động rất rộng, từ 10% đến 65% tuỳ danh sách ([Stadler và cs. 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf), đọc toàn văn). Ngược lại, khi kể tự do về trải nghiệm thật, chi tiết mất dần theo thời gian nhưng phần được kể ra đúng tới 93–95% ([Diamond và cs. 2020](https://doi.org/10.1177/0956797620954812)). **Giống người nghĩa là thiếu nhiều, sai ít, và khi sai thì sai về phía điều quen thuộc**; bịa đều đặn không phải là giống người.

**Không có một tỉ lệ chung cho việc "cấy" ký ức giả.** Trên cùng một bộ dữ liệu, con số đi từ 35% xuống 4% tuỳ cách định nghĩa "có ký ức giả" ([Andrews & Brewin 2024](https://discovery.ucl.ac.uk/id/eprint/10203801/1/Applied%20Cognitive%20Psychology%20-%202024%20-%20Andrews%20-%20Lost%20in%20the%20Mall%20Interrogating%20Judgements%20of%20False%20Memory.pdf)), và cách siết định nghĩa đó cũng bị phản biện ([Wade và cs. 2025](https://doi.org/10.1002/acp.70028)). **Tự tin cũng không đồng nghĩa với đúng.** Mười năm sau sự kiện 11/9, người ta vẫn rất tự tin về ký ức của mình, nhưng độ tự tin gần như không liên quan đến độ nhất quán với lời kể ban đầu, r = 0,07 ([Hirst và cs. 2015](https://scan.psych.columbia.edu/papers/Hirst_et_al_2015.pdf)).

## AI đã có từng mảnh, chưa có bộ nhớ sống hoàn chỉnh

Khó khăn lớn nhất là *catastrophic forgetting* (quên thảm hoạ): mạng học cái mới thì cái cũ bị ghi đè đột ngột. Trong một bài kiểm tra học lần lượt các chữ số viết tay, mạng không được bảo vệ chỉ đạt 19,9%, mạng tự sinh lại ví dụ cũ để ôn đạt 90,8%, còn mạng học mọi thứ cùng lúc đạt 97,9% ([van de Ven & Tolias 2019](https://arxiv.org/abs/1904.07734)). Con người quên từ từ và giữ lại thứ hay gặp; quên thảm hoạ thì xoá gần như tất cả. **Mục tiêu là quên từ từ, không phải quên nhiều.**

**Mô hình gần ý bạn nhất** là của Spens và Burgess (2024). Một mạng nhanh ghi trải nghiệm ngay lần đầu, rồi phát lại để dạy một mạng chậm có khả năng *tạo sinh*, tức tự dựng lại hình ảnh từ hiểu biết chung. Mô hình này tái hiện được lỗi kiểu DRM. Các tác giả nói rõ họ **chưa mô phỏng sự phai, việc xoá hay giới hạn dung lượng** của phần nhanh ([Spens & Burgess 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10963272/)). Đó đúng là khoảng trống bạn quan tâm, và đủ nhỏ để thử.

**Titans của Google** có một bộ nhớ tự cập nhật trong lúc đọc. Bỏ cơ chế quên đi thì kết quả kém rõ ([Titans](https://arxiv.org/html/2501.00663v1)). Tuy vậy, một nhóm độc lập làm lại ở quy mô nhỏ thấy rằng chỉ cập nhật bộ nhớ, còn phần mạng chính đứng yên, thì **chưa đủ để học được điều đáng kể** ([Titans Revisited](https://arxiv.org/html/2510.09551v1)). Một nghiên cứu nhỏ khác, trình bày ở sự kiện bên lề hội nghị, thấy tốc độ phai cố định thu lại gần hết lợi ích, còn luật quên tự thiết kế theo bất ngờ lại *kém hơn* ([NeurIPS 2026](https://neurips.cc/virtual/2026/180037)). Một hệ khác học nhanh nhưng kiến thức cũ bị "xả đi và thay thế" khi đổi chủ đề ([FwPKM](https://arxiv.org/html/2601.00671)). Những hệ này chủ yếu nhớ trong một văn bản dài; tôi không tìm thấy thử nghiệm nào kéo dài nhiều tuần trên trải nghiệm thật.

**Vì sao mô hình chat hiện nay không phải lời giải sẵn có?** GPT-4.1 nhận lại danh sách 12 từ hoàn hảo ở mọi vị trí ([arXiv 2509.17138](https://arxiv.org/html/2509.17138)). Nó đang đọc lại văn bản còn nguyên trước mắt, tức gần với "nhìn lại ghi chú" hơn là nhớ.

## Đề xuất: một mạng nhanh, một mạng chậm và những lúc nghỉ

> **Trạng thái: đề xuất chưa được thử.** Mọi thứ trong phần này là suy luận thiết kế. Sinh học chỉ gợi ý nguyên tắc; không có dữ liệu ở người nào cho sẵn tốc độ phai hay số lần ôn để chép vào mạng.

| Bộ phận | Làm gì | Gợi ý từ trí nhớ người |
|---|---|---|
| Cửa vào hẹp | Chỉ xử lý vài cụm mỗi lúc; mọi thứ lọt qua đều để lại ít nhất một vết mờ | Trí nhớ làm việc nhỏ, chú ý là cửa chính |
| Mạng nhanh | Ghi ngay sau một lần gặp; kích thước cố định, các ký ức **chồng lên nhau** trong cùng bộ trọng số; phai ở vài tốc độ | Học nhanh, nhiễu lẫn nhau, quên nhanh rồi chậm |
| Mạng chậm | Mạng tạo sinh, đổi từng chút, học ý chính và quy luật | Hiểu biết chung, tự điền chỗ thiếu |
| Tự nhớ | Đầu vào hiện tại luôn khơi trí nhớ; ký ức chỉ bật ra khi vừa khớp mạnh vừa đủ riêng biệt | Ký ức tự đến nhờ gợi ý độc đáo |
| Đọc rồi ghi | Đọc trạng thái cũ, so với hiện tại, sau đó ghi lại một lượng nhỏ bản vừa dựng | Nhớ lại làm ký ức mạnh lên và có thể lệch đi |
| Lúc nghỉ | Mạng nhanh phát lại, trộn với mẫu cũ do mạng chậm tự sinh; số lượt có hạn | Ôn khi ngủ và khi nghỉ |
| Độ tự tin | Tính riêng, không coi là thước đo đúng sai | Tự tin và chính xác có thể tách nhau |

**Điểm khác với ghi chú, RAG và graph** nằm ở mạng nhanh. RAG lưu từng mẩu văn bản rồi tìm lại; graph lưu các nút và đường nối. Ở đây không có mục nào để mở ra xem: mỗi trải nghiệm làm lệch đi một chút cùng một bộ số. Bản Hopfield hiện đại trong mô hình Spens và Burgess là bộ nhớ gọi lại bằng một mảnh gợi ý, nhưng nếu cứ thêm từng mẫu vào thì nó gần với một danh sách được lưu. Vì vậy tôi đề xuất thay bằng bộ trọng số có kích thước cố định, theo tinh thần của *fast weights* (trọng số nhanh), vốn được đề ra để khỏi phải lưu các bản sao của hoạt động trong mạng ([Ba và cs. 2016](https://arxiv.org/abs/1610.06258)). Cái giá là khó xem, khó sửa và khó xoá riêng một ký ức. Với thông tin riêng tư hoặc cần chính xác, đây là nhược điểm thật.

**Luật ghi không nên là "bất ngờ hơn thì ghi mạnh hơn".** Bản đầu tiên nên ghi với cường độ cố định. Sau đó mới thử một cửa ghi kết hợp mức liên quan, độ khớp với điều đã biết và mức mà trải nghiệm làm thay đổi hiểu biết của mạng. Khi nghe truyện, ranh giới sự kiện mà người nghe cảm nhận đi cùng mức *thay đổi niềm tin*, không đi cùng độ hiếm của từ ([Kumar và cs. 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9900968)). Cửa ghi này chỉ được giữ lại nếu thắng bản đối chứng.

### Thí nghiệm đầu tiên: một dòng ảnh nhỏ, sáu dấu hiệu

Câu hỏi là: *một mạng có dung lượng giới hạn, tự phai và tự ôn có quên theo kiểu người hơn mạng thường không?* Ta cho mạng xem lần lượt các ảnh nhỏ, chẳng hạn từ bộ MNIST (chữ số viết tay), kèm các nhóm hình mới tự tạo quanh một "hình gốc" **không bao giờ được cho xem**. Hình gốc đóng vai từ "ngủ" trong DRM. Mạng không nhận lệnh "lưu" hay "tìm". Muốn kiểm tra, ta đưa nửa bức ảnh và xem nó dựng lại nửa kia ra sao. Người làm thí nghiệm giữ nhật ký ảnh để chấm điểm, nhưng mạng không được truy cập nhật ký đó.

Mỗi lần kiểm tra phải chạy trên một bản sao của mạng, vì chính việc nhớ lại sẽ làm thay đổi trí nhớ. "Thời gian" nên đo theo hai cách, số ảnh mới xen vào và số bước trôi qua, vì chưa có quy đổi được thống nhất giữa thời gian của mạng và của người.

| Dấu hiệu | Kết quả cần thấy | Ghi chú |
|---|---|---|
| 1. Đường quên | Mất nhanh rồi chậm dần | Bằng chứng yếu nếu đứng một mình, vì vài tốc độ phai đã gần như tạo sẵn nó |
| 2. Giãn cách | Ôn rải thắng ôn dồn khi kiểm tra muộn; khoảng nghỉ tốt nhất dài ra khi cần nhớ lâu hơn | **Bắt buộc** |
| 3. Nhớ sai có cấu trúc | Nhận nhầm hình gốc chưa từng thấy nhiều hơn hẳn hình không liên quan | **Bắt buộc**, đi kèm test âm tính |
| 4. Tự nhớ so với xem lại | Tự nhớ thắng khi kiểm tra muộn | Kiểm tra trực tiếp ý "nhớ lại cũng là ghi" |
| 5. Bận so với nghỉ | Nhiều ảnh mới xen vào làm quên nhiều hơn khoảng nghỉ cùng số bước | Một phần do thiết kế tạo ra |
| 6. Ý chính so với chi tiết | Còn đúng loại hình lâu hơn đúng từng nét | So mỗi điểm với mức đoán bừa của nó |

**Test âm tính** kiểm tra điều *không được* xảy ra: mạng không được "nhận ra" hình chẳng liên quan. Trong một thí nghiệm DRM, người ta nhận nhầm từ liên quan ở mức 0,84 nhưng từ không liên quan chỉ 0,02 (số trích trong [Stadler và cs. 1999](https://link.springer.com/content/pdf/10.3758/BF03211543.pdf)). Thiếu test này, một mạng bịa lung tung cũng sẽ "đạt" DRM.

| Bản đối chứng | Loại trừ khả năng nào |
|---|---|
| Mạng thường học lần lượt | Hiệu ứng có sẵn, không cần kiến trúc mới |
| Mạng thường có kho ảnh cũ để ôn | Chỉ cần ôn là đủ |
| Bản Hopfield lưu từng mẫu, không phai | Phai và giới hạn dung lượng không đóng góp gì |
| Kho lưu trữ có điểm giảm dần theo thời gian | Một công thức đơn giản cũng làm được |
| Bản đầy đủ nhưng chỉ có một tốc độ phai cố định | Nhiều tốc độ phai là thừa |
| Bản đầy đủ nhưng tắt "đọc rồi ghi", hoặc tắt lúc nghỉ | Bộ phận đó là thừa |
| Cửa ghi ngẫu nhiên, cùng tổng lượng ghi | Cửa ghi "thông minh" thực ra không giúp gì |

**Tiêu chí thất bại cần chốt trước khi chạy.** Các ngưỡng sau là lựa chọn của tôi, không phải chuẩn khoa học. Chạy ít nhất 5 lần với khởi tạo ngẫu nhiên khác nhau, và chỉnh tham số trên bộ ảnh riêng. **Ý tưởng bị coi là thất bại ở dạng này nếu xảy ra bất kỳ điều nào sau đây:** đạt dưới 4 trên 6 dấu hiệu; trượt dấu hiệu 2 hoặc 3; nhận nhầm hình không liên quan quá 10%; ảnh gặp nhiều lần bị quên nhanh như ảnh chỉ gặp một lần (dấu hiệu của quên thảm hoạ); hoặc một bản đối chứng đơn giản hơn đạt ngang bằng. Riêng cửa ghi, nếu không thắng cửa ngẫu nhiên thì bỏ cửa ghi và giữ phần còn lại.

**Về phần cứng (ước lượng, chưa chạy gì).** Một bộ thí nghiệm học liên tục có sẵn ghi rằng bản demo chữ số mất khoảng 6 phút trên CPU máy bàn ([continual-learning](https://github.com/GMvandeVen/continual-learning)). Từ đó tôi đoán mạng cỡ này chạy được trên máy của bạn (8 luồng CPU, khoảng 15 GB RAM, không có card đồ hoạ rời), dù chạy đủ mọi bản đối chứng sẽ lâu hơn nhiều. Các hệ như Titans ở quy mô đã công bố thì không thực tế trên máy này.

**Thứ tự nên làm:** chạy demo đó để tận mắt thấy quên thảm hoạ; dựng lại một ví dụ trong [mã nguồn của Spens và Burgess](https://github.com/ellie-as/generative-memory); thay mạng nhanh bằng bản có kích thước cố định và biết phai; sau cùng mới thêm lúc nghỉ và cửa ghi. Kho mã này không thấy có giấy phép, nên hãy hỏi tác giả trước khi phát hành lại bản sửa đổi.

## Kết luận

Điều đáng giữ nhất từ trực giác của bạn là một nguyên tắc thiết kế: **đừng tách "ghi", "nhớ" và "quên" thành ba chức năng riêng**. Hãy để chúng là ba mặt của cùng một thay đổi trong mạng. Khi đó ôn giãn cách, nhớ sai về phía điều quen và ký ức cũ mờ đi có cơ hội tự xuất hiện mà không cần viết luật cho từng thứ. Đó cũng là phép thử công bằng nhất: hành vi nào phải lập trình riêng thì chưa chứng tỏ được gì về cơ chế.

Nếu thí nghiệm thành công, bạn sẽ có một món đồ chơi quên ảnh theo *kiểu* người, chưa phải một trợ lý có trí nhớ người. Nếu thất bại, bảng đối chứng vẫn cho biết bộ phận nào là thừa. Câu hỏi khó nhất còn để ngỏ là làm sao để mạng chọn được *điều gì* nên quên, thay vì chỉ quên nhanh hay chậm. Tôi chưa thấy hệ thống nào giải được việc đó một cách thuyết phục.
