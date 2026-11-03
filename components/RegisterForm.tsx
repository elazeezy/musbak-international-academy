"use client";

import { useState, useTransition, type FormEvent } from "react";
import { submitEnrollmentRequestAction, type EnrollmentRequestResult } from "@/app/actions/public";

type CourseOption = { id: string; name: string; group: string };

const copy = {
  en: {
    name: "Full name",
    email: "Email address",
    phone: "Phone / WhatsApp (optional)",
    country: "Country (optional)",
    timezone: "Time zone (optional)",
    timezoneHint: "e.g. GMT+1, Asia/Riyadh",
    studentType: "Who is this for?",
    self: "Myself (adult)",
    child: "My child",
    other: "Someone else",
    ageGroup: "Age or level (optional)",
    ageHint: "e.g. 8 years old, adult beginner, Grade 10",
    courses: "Which courses are you interested in?",
    coursesHint: "Pick one or more. You can change this later.",
    days: "Preferred days (optional)",
    daysHint: "Choose as many as you like.",
    time: "Preferred time (optional)",
    timeHint: "e.g. after 5pm my time, weekend mornings",
    message: "Anything else we should know? (optional)",
    submit: "Submit registration",
    submitting: "Sending…",
    successTitle: "Registration received!",
    successBody: "Thank you. Our team will contact you shortly to arrange your free trial class and schedule.",
    invalid: "Please enter your name, a valid email, and pick at least one course.",
    failed: "Something went wrong. Please try again, or message us on WhatsApp.",
    weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  },
  ar: {
    name: "الاسم الكامل",
    email: "البريد الإلكتروني",
    phone: "الهاتف / واتساب (اختياري)",
    country: "الدولة (اختياري)",
    timezone: "المنطقة الزمنية (اختياري)",
    timezoneHint: "مثال: GMT+3، Asia/Riyadh",
    studentType: "لمن هذا التسجيل؟",
    self: "لنفسي (بالغ)",
    child: "لطفلي",
    other: "لشخص آخر",
    ageGroup: "العمر أو المستوى (اختياري)",
    ageHint: "مثال: 8 سنوات، مبتدئ بالغ، الصف العاشر",
    courses: "ما الدورات التي تهتم بها؟",
    coursesHint: "اختر دورة أو أكثر. يمكنك التغيير لاحقًا.",
    days: "الأيام المفضلة (اختياري)",
    daysHint: "اختر ما تشاء من الأيام.",
    time: "الوقت المفضل (اختياري)",
    timeHint: "مثال: بعد الخامسة مساءً بتوقيتي، صباح نهاية الأسبوع",
    message: "هل من شيء آخر نود معرفته؟ (اختياري)",
    submit: "إرسال التسجيل",
    submitting: "جارٍ الإرسال…",
    successTitle: "تم استلام التسجيل!",
    successBody: "شكرًا لك. سيتواصل معك فريقنا قريبًا لترتيب حصتك التجريبية المجانية والجدول.",
    invalid: "يرجى إدخال اسمك وبريد إلكتروني صالح واختيار دورة واحدة على الأقل.",
    failed: "حدث خطأ ما. حاول مرة أخرى أو راسلنا على واتساب.",
    weekdays: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  },
  fr: {
    name: "Nom complet",
    email: "Adresse e-mail",
    phone: "Téléphone / WhatsApp (facultatif)",
    country: "Pays (facultatif)",
    timezone: "Fuseau horaire (facultatif)",
    timezoneHint: "ex. GMT+1, Africa/Lagos",
    studentType: "Pour qui est cette inscription ?",
    self: "Pour moi (adulte)",
    child: "Pour mon enfant",
    other: "Pour quelqu’un d’autre",
    ageGroup: "Âge ou niveau (facultatif)",
    ageHint: "ex. 8 ans, adulte débutant, 3e",
    courses: "Quels cours vous intéressent ?",
    coursesHint: "Choisissez un ou plusieurs cours. Modifiable plus tard.",
    days: "Jours préférés (facultatif)",
    daysHint: "Choisissez autant de jours que vous voulez.",
    time: "Horaire préféré (facultatif)",
    timeHint: "ex. après 17h mon heure, le week-end le matin",
    message: "Autre chose à nous signaler ? (facultatif)",
    submit: "Envoyer l’inscription",
    submitting: "Envoi…",
    successTitle: "Inscription reçue !",
    successBody: "Merci. Notre équipe vous contactera bientôt pour organiser votre cours d’essai gratuit et votre planning.",
    invalid: "Veuillez saisir votre nom, un e-mail valide et choisir au moins un cours.",
    failed: "Une erreur est survenue. Réessayez ou écrivez-nous sur WhatsApp.",
    weekdays: ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
  },
} as const;

export function RegisterForm({ lang, courses }: { lang: "en" | "ar" | "fr"; courses: CourseOption[] }) {
  const t = copy[lang];
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<EnrollmentRequestResult | null>(null);

  const input =
    "mt-1 min-h-11 w-full rounded-xl border border-[#D6E8F1] bg-white px-3 text-sm text-[#001A3F] outline-none focus-visible:ring-2 focus-visible:ring-[#35B8FF]";
  const groups = [...new Set(courses.map((course) => course.group))];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set("lang", lang);
    formData.set("locale", lang);
    setResult(null);
    startTransition(async () => {
      const outcome = await submitEnrollmentRequestAction(formData);
      setResult(outcome);
      if (outcome.ok) form.reset();
    });
  }

  if (result?.ok) {
    return (
      <div className="rounded-2xl border border-[#B7E5FB] bg-[#F2FAFF] p-8 text-center" aria-live="polite">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#35B8FF] text-2xl text-white">✓</div>
        <h2 className="mt-4 text-xl font-bold text-[#07518B]">{t.successTitle}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#35566B]">{t.successBody}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {/* Honeypot — hidden from real users */}
      <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 opacity-0" />

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.name}
          <input name="full_name" required minLength={2} maxLength={120} disabled={pending} className={input} />
        </label>
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.email}
          <input name="email" type="email" required maxLength={254} disabled={pending} className={input} />
        </label>
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.phone}
          <input name="phone" type="tel" maxLength={40} disabled={pending} className={input} />
        </label>
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.country}
          <input name="country" maxLength={80} disabled={pending} className={input} />
        </label>
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.studentType}
          <select name="student_type" disabled={pending} className={input}>
            <option value="self">{t.self}</option>
            <option value="child">{t.child}</option>
            <option value="other">{t.other}</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.ageGroup}
          <input name="age_group" maxLength={40} placeholder={t.ageHint} disabled={pending} className={input} />
        </label>
      </div>

      <fieldset>
        <legend className="text-sm font-bold text-[#001A3F]">{t.courses}</legend>
        <p className="mt-1 text-xs text-[#718A9A]">{t.coursesHint}</p>
        <div className="mt-3 space-y-4">
          {groups.map((group) => (
            <div key={group}>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#087CC1]">{group}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {courses
                  .filter((course) => course.group === group)
                  .map((course) => (
                    <label key={course.id} className="flex items-start gap-2 rounded-xl border border-[#E4EEF3] bg-[#F8FCFE] px-3 py-2 text-xs font-medium hover:border-[#9BD4F2]">
                      <input type="checkbox" name="course_ids" value={course.id} disabled={pending} className="mt-0.5 h-4 w-4 accent-[#087CC1]" />
                      <span className="text-[#35566B]">{course.name}</span>
                    </label>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-bold text-[#001A3F]">{t.days}</legend>
        <p className="mt-1 text-xs text-[#718A9A]">{t.daysHint}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {t.weekdays.map((label, index) => (
            <label key={index} className="flex cursor-pointer items-center gap-2 rounded-full border border-[#D6E8F1] bg-white px-3 py-2 text-xs font-semibold text-[#35566B] hover:border-[#35B8FF] has-[:checked]:border-[#35B8FF] has-[:checked]:bg-[#E8F7FF] has-[:checked]:text-[#07518B]">
              <input type="checkbox" name="preferred_days" value={index} disabled={pending} className="h-4 w-4 accent-[#087CC1]" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.time}
          <input name="preferred_time" maxLength={60} placeholder={t.timeHint} disabled={pending} className={input} />
        </label>
        <label className="text-xs font-semibold text-[#2A4257]">
          {t.timezone}
          <input name="timezone" maxLength={80} placeholder={t.timezoneHint} disabled={pending} className={input} />
        </label>
      </div>

      <label className="block text-xs font-semibold text-[#2A4257]">
        {t.message}
        <textarea name="message" maxLength={2000} rows={3} disabled={pending} className="mt-1 w-full rounded-xl border border-[#D6E8F1] bg-white px-3 py-2 text-sm text-[#001A3F] outline-none focus-visible:ring-2 focus-visible:ring-[#35B8FF]" />
      </label>

      {result && !result.ok && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {result.reason === "invalid" ? t.invalid : t.failed}
        </p>
      )}

      <button
        disabled={pending}
        className="min-h-12 w-full rounded-full bg-[#001A3F] px-6 text-sm font-bold text-white transition-colors hover:bg-[#06274D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35B8FF] disabled:opacity-60 sm:w-auto"
      >
        {pending ? t.submitting : t.submit}
      </button>
    </form>
  );
}
