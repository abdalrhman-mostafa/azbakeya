namespace Azbakeya.Api.Development;

/// <summary>
/// The data the development seed writes. Nothing here is generated at run time: every book was
/// looked up on Open Library by its ISBN and the title, author, publisher and page count below are
/// what that lookup returned, so the cover chain resolves and the bibliographic block is not a
/// placeholder. The ISBNs are the real ones, which is why the covers appear.
/// </summary>
public sealed record SeedBranch(
    string Label,
    string StreetAddress,
    string District,
    string Phone,
    string Hours,
    double Lat,
    double Lng);

/// <summary>
/// One seeded account. <paramref name="District"/> and <paramref name="Governorate"/> are matched
/// against the district list the migrations load, by English name, so the seed never hardcodes an
/// identity value that a re-seeded database might hand out differently.
/// </summary>
public sealed record SeedAccount(
    string Key,
    string FullName,
    string Email,
    string Phone,
    string AccountType,
    string Governorate,
    string District,
    string? StoreName,
    string? Bio,
    SeedBranch[] Branches);

/// <summary>
/// One listing, which is one copy of one book: seller, the book, and what the seller says about it.
/// <paramref name="Price"/> is null for an EXCHANGE listing, which the validator requires and the
/// database enforces. <paramref name="Branch"/> names a branch of the selling bookstore, by label.
/// </summary>
public sealed record SeedListing(
    string Seller,
    string Isbn,
    string Title,
    string Author,
    string Publisher,
    string Language,
    string Genre,
    int Pages,
    string Condition,
    string Type,
    decimal? Price,
    string Description,
    string Status = "ACTIVE",
    string? Branch = null);

/// <summary>A message one side of a seeded conversation wrote.</summary>
public sealed record SeedMessage(bool FromSeller, string Body);

/// <summary>
/// A conversation about one listing, and what happened to it. <paramref name="ReadBy"/> is the side
/// that has opened it: the other side's unread count is what the message screen shows.
/// </summary>
public sealed record SeedConversation(
    string Buyer,
    string Seller,
    string ListingIsbn,
    SeedMessage[] Messages,
    bool ReadBySeller);

/// <summary>What a seeded exchange proposal should end up as.</summary>
public enum SeedProposalState
{
    Pending,
    Declined,
    Countered,
    Accepted,
    Completed
}

/// <summary>
/// One exchange proposal. The target is the receiver's book; the offered ones are the proposer's.
/// The state is reached through the same repository calls the endpoints use, never by writing a
/// status: a Declined proposal is declined by its receiver, an Accepted one is accepted, and an
/// Accepted one that is then completed is what turns its books into EXCHANGED.
/// </summary>
public sealed record SeedProposal(
    string Proposer,
    string Receiver,
    string TargetIsbn,
    string[] OfferedIsbns,
    decimal CashDifference,
    SeedProposalState State);

public static class SeedData
{
    /// <summary>The password every seeded account signs in with. Development only.</summary>
    public const string Password = "Azbakeya2026";

    public static readonly SeedAccount[] Accounts =
    [
        new("nour", "نور حسن عبد الرحمن", "nour.hassan@azbakeya.test", "+201001234567",
            "INDIVIDUAL", "Cairo", "Nasr City 1", null,
            "أقرأ أكثر مما أبيع. الكتب اللي عندي مستعملة بحالة كويسة، وكلها من مكتبتي الشخصية.",
            []),

        new("karim", "كريم مصطفى الشاذلي", "karim.mostafa@azbakeya.test", "+201012345678",
            "INDIVIDUAL", "Giza", "Dokki", null,
            "مهندس، وبجمع طبعات إنجليزية قديمة. البيع والتبديل الاتنين متاحين.",
            []),

        new("salma", "سلمى إبراهيم فؤاد", "salma.ibrahim@azbakeya.test", "+201112345678",
            "INDIVIDUAL", "Alexandria", "Sidi Gaber", null,
            "بقرأ في علم النفس والروايات. بحب أبدّل الكتب بدل ما تتحبس على الرف.",
            []),

        new("omar", "عمر طارق الجندي", "omar.tarek@azbakeya.test", "+201212345678",
            "INDIVIDUAL", "Dakahlia", "Mansoura", null,
            "طالب طب، وبدأت أبيع الكتب اللي خلصت منها عشان أشتري اللي بعدها.",
            []),

        new("yasmin", "ياسمين أشرف سليم", "yasmin.ashraf@azbakeya.test", "+201512345678",
            "INDIVIDUAL", "Cairo", "Maadi", null,
            "بقرأ الروايات وأدب الرحلات، وبحب الكتب المستعملة اللي فيها ملاحظات بالقلم.",
            []),

        new("azbakeya", "مكتبة الأزبكية", "hello@azbakeya.test", "+201001112223",
            "BOOKSTORE", "Cairo", "Azbakeya", "مكتبة الأزبكية",
            "مكتبة عائلية في وسط البلد من ١٩٧٨. بنبيع مستعمل وجديد، وبنشتري مكتبات كاملة.",
            [
                new("الفرع الرئيسي", "١٢ شارع الأزبكية، وسط البلد", "Azbakeya",
                    "+20225751234", "السبت إلى الخميس، ١٠ صباحًا إلى ٩ مساءً", 30.0489, 31.2471),
                new("فرع مصر الجديدة", "٤٤ شارع الحجاز، مصر الجديدة", "Heliopolis",
                    "+20222631234", "يوميًا، ١١ صباحًا إلى ١٠ مساءً", 30.0912, 31.3397),
                new("فرع الزمالك", "٧ شارع البرازيل، الزمالك", "Zamalek",
                    "+20227351234", "السبت إلى الخميس، ١٢ ظهرًا إلى ٨ مساءً", 30.0620, 31.2197),
            ]),

        new("nil", "دار النيل للكتاب", "info@darelneel.test", "+201022223334",
            "BOOKSTORE", "Giza", "Dokki", "دار النيل للكتاب",
            "دار نشر ومكتبة في الدقي. عندنا قسم كبير لكتب الأطفال والكتب الجامعية.",
            [
                new("فرع الدقي", "٣١ شارع التحرير، الدقي", "Dokki",
                    "+20233361234", "السبت إلى الخميس، ٩ صباحًا إلى ١٠ مساءً", 30.0383, 31.2117),
                new("فرع الشيخ زايد", "مول العرب، الشيخ زايد", "Sheikh Zayed",
                    "+20238501234", "يوميًا، ١٠ صباحًا إلى ١١ مساءً", 30.0074, 30.9760),
            ]),

        new("smouha", "مكتبة سموحة للكتاب", "smouha@azbakeya.test", "+201033334445",
            "BOOKSTORE", "Alexandria", "Sidi Gaber", "مكتبة سموحة للكتاب",
            "مكتبة صغيرة في سموحة، متخصصة في الروايات المترجمة والكتب الإنجليزية المستعملة.",
            [
                new("الفرع الوحيد", "١٥ شارع فوزي معاذ، سموحة", "Sidi Gaber",
                    "+2034251234", "السبت إلى الخميس، ١٠ صباحًا إلى ٨ مساءً", 31.2156, 29.9456),
            ]),
    ];

    // seller | isbn | title | author | publisher | language | genre | pages | condition | type | price | description
    public static readonly SeedListing[] Listings =
    [
        // ---------------------------------------------------------------- نور حسن عبد الرحمن
        new("nour", "9789770933077", "يوتوبيا", "أحمد خالد توفيق", "دار الشروق", "ar", "fiction", 186,
            "GOOD", "SALE", 120m, "نسخة دار الشروق، القراءة نظيفة ومفيش كتابة بالقلم."),
        new("nour", "9789770950685", "عزازيل", "يوسف زيدان", "دار الشروق", "ar", "fiction", 472,
            "LIKE_NEW", "EXCHANGE", null, "قريتها مرة واحدة، وبحب أبدّلها بحاجة في التاريخ أو الفلسفة."),
        new("nour", "9780140449136", "Crime and Punishment", "Fyodor Dostoevsky", "Penguin Classics", "en",
            "fiction", 671, "GOOD", "BOTH", 180m, "Penguin Classics, McDuff translation. Spine creased, pages clean."),
        new("nour", "9780316769488", "The Catcher in the Rye", "J. D. Salinger", "Little, Brown and Company",
            "en", "fiction", 224, "ACCEPTABLE", "SALE", 75m, "Well read: cover worn at the corners, no markings inside."),
        new("nour", "9780062316097", "Sapiens: A Brief History of Humankind", "Yuval Noah Harari", "Harper",
            "en", "history", 464, "LIKE_NEW", "SALE", 320m, "Harper hardback, dust jacket intact.", "SOLD"),
        new("nour", "9789770933954", "اللغز وراء السطور", "أحمد خالد توفيق", "دار الشروق", "ar", "non-fiction", 228,
            "GOOD", "SALE", 95m, "أحاديث عن الكتابة والقراءة، نسخة دار الشروق."),
        new("nour", "9789771100027", "العسكري الأسود", "يوسف إدريس", "نهضة مصر", "ar", "poetry-literature", 70,
            "ACCEPTABLE", "SALE", 40m, "مجموعة قصص قصيرة، الطبعة قديمة والورق مصفر شوية."),

        // ---------------------------------------------------------------- كريم مصطفى الشاذلي
        new("karim", "9789776467552", "في ممر الفئران", "أحمد خالد توفيق", "دار الكرمة", "ar", "fiction", 384,
            "LIKE_NEW", "SALE", 150m, "طبعة الكرمة، مغلفة بغلاف بلاستيك من أول يوم."),
        new("karim", "9780374533557", "Thinking, Fast and Slow", "Daniel Kahneman", "Farrar, Straus and Giroux",
            "en", "self-development", 499, "GOOD", "SALE", 240m, "Paperback, a few pencil notes in the first two chapters."),
        new("karim", "9780142437230", "Don Quixote", "Miguel de Cervantes", "Penguin Classics", "en", "fiction", 1023,
            "GOOD", "EXCHANGE", null, "Penguin Classics, Grossman translation. Happy to swap for Arabic fiction."),
        new("karim", "9780812981605", "The Power of Habit", "Charles Duhigg", "Random House", "en",
            "self-development", 405, "LIKE_NEW", "BOTH", 200m, "Read once, no marks. Swap or buy, either is fine."),
        new("karim", "9780385537858", "Inferno", "Dan Brown", "Doubleday", "en", "mystery-thriller", 480,
            "GOOD", "SALE", 130m, "Doubleday hardback, dust jacket has a small tear at the top."),
        new("karim", "9789953890531", "ذاكرة الجسد", "أحلام مستغانمي", "دار الآداب", "ar", "romance", 404,
            "GOOD", "SALE", 110m, "طبعة دار الآداب، الغلاف سليم والداخل نظيف."),
        new("karim", "9789774240584", "Midaq Alley", "Naguib Mahfouz", "The American University in Cairo Press",
            "en", "fiction", 246, "GOOD", "SALE", 140m, "AUC Press translation of زقاق المدق.", "SOLD"),

        // ---------------------------------------------------------------- سلمى إبراهيم فؤاد
        new("salma", "9786144259276", "موت صغير", "محمد حسن علوان", "دار الساقي", "ar", "fiction", 591,
            "LIKE_NEW", "SALE", 190m, "طبعة دار الساقي، قريتها مرة واحدة بس."),
        new("salma", "9780141439518", "Pride and Prejudice", "Jane Austen", "Penguin Books", "en", "fiction", 435,
            "GOOD", "EXCHANGE", null, "Penguin edition. Swap for anything on my wishlist in the chat."),
        new("salma", "9780143127741", "The Body Keeps the Score", "Bessel van der Kolk", "Penguin Books", "en",
            "health-medicine", 464, "LIKE_NEW", "SALE", 260m, "Bought new, read carefully, no highlighting."),
        new("salma", "9789778200232", "زغازيغ", "أحمد خالد توفيق", "كيان", "ar", "fiction", 200,
            "GOOD", "BOTH", 85m, "طبعة كيان. البيع أو التبديل."),
        new("salma", "9780064400558", "Charlotte's Web", "E. B. White", "HarperCollins", "en", "children", 184,
            "ACCEPTABLE", "SALE", 55m, "A reading copy for a child: creased cover, sound pages."),
        new("salma", "9789777951326", "الوسادة الخالية", "إحسان عبد القدوس", "المصرية اللبنانية", "ar", "romance", 180,
            "GOOD", "SALE", 70m, "طبعة المصرية اللبنانية، حالة جيدة."),
        new("salma", "9780099560432", "Ready Player One", "Ernest Cline", "Arrow Books", "en", "science-fiction", 372,
            "GOOD", "SALE", 145m, "Arrow paperback, read twice, no writing."),

        // ---------------------------------------------------------------- عمر طارق الجندي
        new("omar", "9789770934401", "موسم صيد الغزلان", "أحمد مراد", "دار الشروق", "ar", "fiction", 333,
            "GOOD", "SALE", 130m, "طبعة دار الشروق، حالة جيدة."),
        new("omar", "9789770933824", "أرض الإله", "أحمد مراد", "دار الشروق", "ar", "fiction", 410,
            "LIKE_NEW", "EXCHANGE", null, "قريتها مرة واحدة، ومحتاج أبدّلها بحاجة في الطب."),
        new("omar", "9780439708180", "Harry Potter and the Sorcerer's Stone", "J. K. Rowling", "Scholastic", "en",
            "children", 309, "ACCEPTABLE", "SALE", 90m, "Scholastic paperback, well loved, all pages present."),
        new("omar", "9780553380163", "A Brief History of Time", "Stephen Hawking", "Bantam", "en", "science-tech", 212,
            "GOOD", "SALE", 175m, "Bantam edition, no notes."),
        new("omar", "9780141393056", "Animal Farm", "George Orwell", "Penguin Classics", "en", "fiction", 128,
            "GOOD", "SALE", 65m, "Penguin Classics, small format."),
        new("omar", "9789779920870", "أمواج أكما", "عمرو عبد الحميد", "عصير الكتب", "ar", "fantasy", 320,
            "LIKE_NEW", "SALE", 160m, "لسه مجهزتها للنشر، محتاج أراجع السعر قبل ما أنزّلها.", "DRAFT"),

        // ---------------------------------------------------------------- ياسمين أشرف سليم
        new("yasmin", "9780062060624", "The Song of Achilles", "Madeline Miller", "Ecco", "en", "fiction", 408,
            "LIKE_NEW", "SALE", 230m, "Ecco paperback, read once."),
        new("yasmin", "9780241968581", "One Hundred Years of Solitude", "Gabriel García Márquez", "Penguin", "en",
            "fiction", 432, "GOOD", "BOTH", 210m, "Penguin modern classics. Swap or buy."),
        new("yasmin", "9789770933428", "الصرخة", "رضوى عاشور", "دار الشروق", "ar", "fiction", 200,
            "GOOD", "SALE", 100m, "طبعة دار الشروق، الغلاف سليم."),
        new("yasmin", "9780140177398", "Of Mice and Men", "John Steinbeck", "Penguin Books", "en", "fiction", 107,
            "ACCEPTABLE", "SALE", 45m, "A copy someone else read first: pencilled notes on a few pages."),
        new("yasmin", "9781501161933", "The Seven Husbands of Evelyn Hugo", "Taylor Jenkins Reid",
            "Washington Square Press", "en", "fiction", 400, "LIKE_NEW", "EXCHANGE", null,
            "Read once. Looking to swap for Arabic fiction."),
        new("yasmin", "9780060254926", "Where the Wild Things Are", "Maurice Sendak", "Bodley Head", "en",
            "children", 37, "ACCEPTABLE", "SALE", 60m, "Picture book, cover rubbed, all pages clean."),
        new("yasmin", "9789771104247", "العيب", "يوسف إدريس", "نهضة مصر", "ar", "fiction", 160,
            "GOOD", "SALE", 75m, "طبعة نهضة مصر.", "SOLD"),

        // ---------------------------------------------------------------- مكتبة الأزبكية
        new("azbakeya", "9789770930816", "بين القصرين", "نجيب محفوظ", "دار الشروق", "ar", "fiction", 520,
            "GOOD", "SALE", 140m, "الجزء الأول من الثلاثية، طبعة دار الشروق.", "ACTIVE", "الفرع الرئيسي"),
        new("azbakeya", "9789776467569", "رحلة الدم", "إبراهيم عيسى", "دار الكرمة", "ar", "fiction", 708,
            "LIKE_NEW", "SALE", 220m, "طبعة الكرمة، نسخة نظيفة.", "ACTIVE", "فرع مصر الجديدة"),
        new("azbakeya", "9789776307353", "صحيح البخاري", "الإمام البخاري", "دار ابن الجوزي", "ar", "religion", 1012,
            "LIKE_NEW", "SALE", 480m, "مجلد واحد، ورق شامواه، الخط واضح.", "ACTIVE", "الفرع الرئيسي"),
        new("azbakeya", "9789953432540", "مقدمة ابن خلدون", "عبد الرحمن بن خلدون", "المكتبة العصرية", "ar",
            "history", 630, "GOOD", "BOTH", 350m, "طبعة المكتبة العصرية، مجلد متين.", "ACTIVE", "فرع الزمالك"),
        new("azbakeya", "9780140449266", "The Count of Monte Cristo", "Alexandre Dumas", "Penguin Classics", "en",
            "fiction", 1276, "GOOD", "SALE", 195m, "Penguin Classics, unabridged, spine solid.",
            "ACTIVE", "فرع مصر الجديدة"),
        new("azbakeya", "9780439023481", "The Hunger Games", "Suzanne Collins", "Scholastic", "en", "children", 384,
            "LIKE_NEW", "SALE", 120m, "Scholastic first paperback printing.", "ACTIVE", "الفرع الرئيسي"),
        new("azbakeya", "9789771117810", "القرآن: محاولة لفهم عصري", "مصطفى محمود", "مكتبة مصر", "ar", "religion", 300,
            "GOOD", "EXCHANGE", null, "طبعة مكتبة مصر. للتبديل بكتاب في الفكر أو التاريخ.",
            "ACTIVE", "فرع الزمالك"),
        new("azbakeya", "9780747532699", "Harry Potter and the Philosopher's Stone", "J. K. Rowling", "Bloomsbury",
            "en", "children", 223, "GOOD", "SALE", 110m, "Bloomsbury paperback, the UK text.", "ACTIVE", "فرع مصر الجديدة"),
        new("azbakeya", "9789770937662", "خداع واحد ممكن", "رضوى الأسود", "دار الشروق", "ar", "fiction", 297,
            "LIKE_NEW", "SALE", 130m, "طبعة دار الشروق، جديدة تقريبًا.", "ACTIVE", "الفرع الرئيسي"),

        // ---------------------------------------------------------------- دار النيل للكتاب
        new("nil", "9789770907375", "ثلاثية غرناطة", "رضوى عاشور", "دار الشروق", "ar", "fiction", 500,
            "GOOD", "SALE", 180m, "الثلاثية كاملة في مجلد واحد، طبعة دار الشروق.", "ACTIVE", "فرع الدقي"),
        new("nil", "9789953520841", "البداية والنهاية", "ابن كثير", "دار ابن كثير", "ar", "religion", 640,
            "GOOD", "SALE", 700m, "مجلد واحد من الطبعة الكاملة، تجليد أصلب من الأصل.", "ACTIVE", "فرع الدقي"),
        new("nil", "9780553418026", "The Martian", "Andy Weir", "Broadway Books", "en", "science-fiction", 387,
            "LIKE_NEW", "SALE", 190m, "Broadway paperback, read once.", "ACTIVE", "فرع الشيخ زايد"),
        new("nil", "9781524763138", "Becoming", "Michelle Obama", "Crown", "en", "biography", 448,
            "LIKE_NEW", "SALE", 280m, "Crown hardback with the dust jacket.", "ACTIVE", "فرع الشيخ زايد"),
        new("nil", "9789776541054", "أماريتا", "عمرو عبد الحميد", "عصير الكتب", "ar", "fantasy", 324,
            "GOOD", "SALE", 95m, "طبعة عصير الكتب.", "ACTIVE", "فرع الدقي"),
        new("nil", "9780141324906", "Diary of a Wimpy Kid", "Jeff Kinney", "Puffin", "en", "children", 217,
            "ACCEPTABLE", "SALE", 50m, "Puffin paperback, a child's copy, all pages there.", "ACTIVE", "فرع الشيخ زايد"),
        new("nil", "9789779921914", "وادي الذئاب المنسية", "عمرو عبد الحميد", "عصير الكتب", "ar", "fantasy", 294,
            "LIKE_NEW", "EXCHANGE", null, "للتبديل، نسخة نظيفة جدًا.", "ACTIVE", "فرع الدقي"),

        // ---------------------------------------------------------------- مكتبة سموحة للكتاب
        new("smouha", "9789774242205", "Palace Walk", "Naguib Mahfouz", "The American University in Cairo Press",
            "en", "fiction", 498, "GOOD", "SALE", 150m, "AUC Press, first volume of the Cairo Trilogy in English."),
        new("smouha", "9789770931608", "قصر الكلام", "جلال عامر", "دار الشروق", "ar", "politics", 408,
            "GOOD", "SALE", 90m, "مقالات جلال عامر، طبعة دار الشروق."),
        new("smouha", "9780061120084", "To Kill a Mockingbird", "Harper Lee", "Harper Perennial", "en", "fiction", 323,
            "GOOD", "SALE", 130m, "Harper Perennial modern classics."),
        new("smouha", "9789770810187", "رحلتي من الشك إلى الإيمان", "مصطفى محمود", "مكتبة مصر", "ar", "religion", 127,
            "GOOD", "SALE", 85m, "طبعة مكتبة مصر."),
        new("smouha", "9780451524935", "1984", "George Orwell", "Signet Classics", "en", "fiction", 328,
            "ACCEPTABLE", "SALE", 70m, "Signet mass market, the afterword by Erich Fromm."),
        new("smouha", "9780374528379", "The Brothers Karamazov", "Fyodor Dostoevsky", "Farrar, Straus and Giroux",
            "en", "fiction", 796, "GOOD", "SALE", 250m, "FSG paperback, Pevear and Volokhonsky translation."),
    ];

    public static readonly SeedConversation[] Conversations =
    [
        new("yasmin", "azbakeya", "9789770930816",
            [
                new(true, "مساء الخير، بين القصرين لسه متاحة في فرع وسط البلد؟"),
                new(false, "أهلاً، أيوه موجودة. طبعة دار الشروق وحالتها كويسة."),
                new(true, "ينفع أحجزها لحد بكرة وأعدّي آخدها؟"),
            ],
            ReadBySeller: false),

        new("karim", "nour", "9789770950685",
            [
                new(true, "عزازيل للتبديل؟ عندي The Power of Habit أو Don Quixote لو ينفع."),
                new(false, "أهلاً كريم. Don Quixote ينفع، بس محتاج أشوف حالة النسخة الأول."),
            ],
            ReadBySeller: false),

        new("salma", "smouha", "9780451524935",
            [
                new(true, "1984 دي طبعة Signet؟ وفيها مقدمة إريك فروم؟"),
                new(false, "أيوه، Signet ومعاها الـ afterword بتاع فروم. النسخة مستعملة بس سليمة."),
            ],
            ReadBySeller: true),

        new("omar", "azbakeya", "9789771117810",
            [
                new(true, "كتاب مصطفى محمود ده للتبديل، صح؟ عندي أرض الإله لو تحبوا."),
                new(false, "أيوه للتبديل. ابعتلنا صور النسخة وأحنا نشوف."),
            ],
            ReadBySeller: false),

        new("salma", "nil", "9789779921914",
            [
                new(true, "وادي الذئاب المنسية لسه موجودة؟ عايزة أبدّلها بالوسادة الخالية."),
            ],
            ReadBySeller: false),

        new("yasmin", "nour", "9780140449136",
            [
                new(true, "Crime and Punishment نسخة Penguin Classics؟"),
                new(false, "أيوه، ترجمة McDuff. الكعب متكسر شوية والباقي نظيف."),
            ],
            ReadBySeller: true),

        new("salma", "karim", "9780142437230",
            [
                new(true, "Don Quixote ترجمة Grossman؟ عندي Pride and Prejudice للتبديل."),
                new(false, "أيوه Grossman. بس أنا مش بقرأ رومانسي، عندك حاجة تانية؟"),
            ],
            ReadBySeller: true),
    ];

    public static readonly SeedProposal[] Proposals =
    [
        // كريم يقترح على نور: كتابه مقابل عزازيل. لسه مفتوح.
        new("karim", "nour", "9789770950685", ["9780812981605"], 0m, SeedProposalState.Pending),

        // ياسمين تقترح على نور، ونور ترفض.
        new("yasmin", "nour", "9780140449136", ["9781501161933"], 50m, SeedProposalState.Declined),

        // سلمى تقترح على كريم، وكريم يرد بعرض مقابل.
        new("salma", "karim", "9780142437230", ["9780141439518"], 0m, SeedProposalState.Countered),

        // عمر ومكتبة الأزبكية: العرض اتقبل، والكتابين محجوزين لحد التسليم.
        new("omar", "azbakeya", "9789771117810", ["9789770933824"], 0m, SeedProposalState.Accepted),

        // سلمى ودار النيل: العرض اتقبل واتم، والكتابين خرجوا من السوق.
        new("salma", "nil", "9789779921914", ["9789777951326"], 0m, SeedProposalState.Completed),
    ];

    /// <summary>Who favourited which listing, by ISBN. Enough for the saved-books screen to be real.</summary>
    public static readonly (string User, string Isbn)[] Favorites =
    [
        ("yasmin", "9789770933077"),
        ("yasmin", "9780062060624"),
        ("yasmin", "9789770930816"),
        ("karim", "9780140449136"),
        ("karim", "9789953432540"),
        ("omar", "9789953520841"),
    ];
}
