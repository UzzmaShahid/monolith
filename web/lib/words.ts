'use client';
import { useApp } from './store';
/* Site engineers can use the app in Urdu. */
const UR: Record<string, string> = {
  Home: 'ہوم', Orders: 'آرڈر', 'Get material': 'سامان منگوائیں', Account: 'اکاؤنٹ', "Today's log": 'آج کی رپورٹ', 'Report a problem': 'مسئلہ بتائیں', 'Your tasks': 'آپ کے کام', 'Your sites': 'آپ کی سائٹس', 'No tasks': 'کوئی کام نہیں',
  'is here': 'پہنچ گیا؟', 'Count it': 'گنتی کریں', 'How much?': 'کتنا؟', 'How many came?': 'کتنا سامان آیا؟', 'When?': 'کب تک؟', Site: 'سائٹ', Material: 'سامان', Unit: 'اکائی', Send: 'بھیجیں', Confirm: 'تصدیق کریں', 'Add photo': 'تصویر لگائیں', 'Uploading': 'تصویر جا رہی ہے',
  missing: 'کم ہے', 'All here': 'سب پورا ہے', Note: 'نوٹ', 'What was done?': 'آج کیا کام ہوا؟', 'What is wrong?': 'کیا مسئلہ ہے؟', Workers: 'مزدور', Weather: 'موسم', clear: 'صاف', hot: 'گرم', rain: 'بارش', fog: 'دھند', wind: 'ہوا',
  Cement: 'سیمنٹ', 'Steel bars': 'سریا', Bricks: 'اینٹیں', Sand: 'ریت', Other: 'کچھ اور', Sent: 'بھیج دیا', Saved: 'محفوظ ہو گیا', Counted: 'گنتی ہو گئی', ordered: 'منگوایا', arrived: 'آیا', Back: 'واپس', bags: 'بوری', tonnes: 'ٹن', pieces: 'عدد', truckloads: 'ٹرک',
  Asked: 'مانگا', Checked: 'چیک ہوا', 'On the way': 'آ رہا ہے', Arrived: 'آ گیا', Paid: 'مکمل', Rejected: 'منع', 'Log out': 'لاگ آؤٹ', Language: 'زبان', 'More came later?': 'باقی سامان آ گیا؟', 'No orders': 'کوئی آرڈر نہیں', Cancel: 'رہنے دیں', 'Part arrived': 'کچھ سامان آیا', Cancelled: 'منسوخ', Changed: 'تبدیل کیا', 'Count corrected': 'گنتی درست کی', 'Change order': 'آرڈر بدلیں', 'Cancel order': 'آرڈر منسوخ کریں', 'Fix the count': 'گنتی درست کریں', 'Correct number': 'صحیح تعداد', 'Why?': 'کیوں؟', Save: 'محفوظ کریں', Approved: 'منظور', 'Nothing to count': 'ابھی کچھ گننا نہیں', due: 'تک',
  Finished: 'مکمل', 'Use a whole number': 'پورا عدد لکھیں', 'more than ordered': 'آرڈر سے زیادہ', Open: 'جاری', 'Extra kept': 'اضافی سامان رکھ لیا', 'Sent back': 'واپس بھیجا', Closed: 'بند', Choose: 'چنیں', kg: 'کلو', boxes: 'ڈبے', feet: 'فٹ', 'square feet': 'مربع فٹ', 'cubic feet': 'مکعب فٹ', metres: 'میٹر', litres: 'لیٹر', rolls: 'رول', sets: 'سیٹ', days: 'دن', months: 'مہینے',
};
export function useWords() {
  const ur = useApp((s) => s.user?.language === 'ur' && s.user.role === 'engineer');
  return { ur: Boolean(ur), t: (s: string) => (ur && UR[s]) || s };
}
