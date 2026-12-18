-- 002_seed_districts.sql
-- 001 seeds governorates and leaves districts to a CSV; registration, listing
-- creation and the browse filters all need a district list, so this migration
-- loads a starter set. Idempotent. Replace from the official list when it arrives.

with seed(gov_en, name_en, name_ar) as (
  values
    ('Cairo','Downtown','وسط البلد'), ('Cairo','Nasr City','مدينة نصر'), ('Cairo','Heliopolis','مصر الجديدة'),
    ('Cairo','Maadi','المعادي'), ('Cairo','Zamalek','الزمالك'), ('Cairo','New Cairo','القاهرة الجديدة'),
    ('Cairo','Shoubra','شبرا'), ('Giza','Dokki','الدقي'), ('Giza','Mohandessin','المهندسين'),
    ('Giza','Haram','الهرم'), ('Giza','Sheikh Zayed','الشيخ زايد'), ('Giza','6th of October','السادس من أكتوبر'),
    ('Alexandria','Sidi Gaber','سيدي جابر'), ('Alexandria','Smouha','سموحة'), ('Alexandria','Miami','ميامي'),
    ('Alexandria','El Raml','الرمل'), ('Qalyubia','Banha','بنها'), ('Qalyubia','Shubra El Kheima','شبرا الخيمة'),
    ('Port Said','El Manakh','المناخ'), ('Port Said','El Sharq','الشرق'), ('Suez','Arbaeen','الأربعين'),
    ('Suez','Ataqah','عتاقة'), ('Dakahlia','Mansoura','المنصورة'), ('Dakahlia','Mit Ghamr','ميت غمر'),
    ('Sharqia','Zagazig','الزقازيق'), ('Sharqia','10th of Ramadan','العاشر من رمضان'), ('Gharbia','Tanta','طنطا'),
    ('Gharbia','El Mahalla El Kubra','المحلة الكبرى'), ('Monufia','Shibin El Kom','شبين الكوم'),
    ('Monufia','Menouf','منوف'), ('Beheira','Damanhour','دمنهور'), ('Beheira','Kafr El Dawwar','كفر الدوار'),
    ('Kafr El Sheikh','Kafr El Sheikh City','كفر الشيخ'), ('Damietta','Damietta City','دمياط'),
    ('Ismailia','Ismailia City','الإسماعيلية'), ('North Sinai','Arish','العريش'),
    ('South Sinai','Sharm El Sheikh','شرم الشيخ'), ('Faiyum','Faiyum City','الفيوم'),
    ('Beni Suef','Beni Suef City','بني سويف'), ('Minya','Minya City','المنيا'), ('Minya','Mallawi','ملوي'),
    ('Asyut','Asyut City','أسيوط'), ('Sohag','Sohag City','سوهاج'), ('Qena','Qena City','قنا'),
    ('Luxor','Luxor City','الأقصر'), ('Aswan','Aswan City','أسوان'), ('Red Sea','Hurghada','الغردقة'),
    ('Red Sea','Marsa Alam','مرسى علم'), ('New Valley','Kharga','الخارجة'),
    ('Matrouh','Marsa Matrouh','مرسى مطروح'), ('Matrouh','El Alamein','العلمين'), ('Matrouh','Siwa','سيوة')
)
insert into auth.districts (governorate_id, name_en, name_ar)
select g.id, s.name_en, s.name_ar
from seed s
join auth.governorates g on g.name_en = s.gov_en
on conflict do nothing;
