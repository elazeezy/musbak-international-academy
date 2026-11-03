import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang } from "@/lib/dictionaries";
import { listCourses } from "@/lib/courses";
import { buildMetadata } from "@/lib/seo";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { WhatsAppFloat } from "@/components/WhatsAppFloat";
import { RegisterForm } from "@/components/RegisterForm";

export const dynamic = "force-static";

const pageCopy = {
  en: {
    eyebrow: "Registration",
    h1: "Register for a class",
    sub: "Tell us who you are and what you’d like to learn. We’ll reach out to arrange your free trial class and build a schedule around you — no payment needed to start.",
    trial: "Free trial class · No card required",
  },
  ar: {
    eyebrow: "التسجيل",
    h1: "سجّل في حصة",
    sub: "أخبرنا من أنت وما الذي ترغب في تعلمه. سنتواصل معك لترتيب حصتك التجريبية المجانية وبناء جدول يناسبك — دون أي دفع للبدء.",
    trial: "حصة تجريبية مجانية · بدون بطاقة",
  },
  fr: {
    eyebrow: "Inscription",
    h1: "Inscrivez-vous à un cours",
    sub: "Dites-nous qui vous êtes et ce que vous souhaitez apprendre. Nous vous contacterons pour organiser votre cours d’essai gratuit et bâtir un planning adapté — sans paiement pour commencer.",
    trial: "Cours d’essai gratuit · Sans carte",
  },
} as const;

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return buildMetadata("en");
  const t = pageCopy[lang];
  return buildMetadata(lang, "/register", { title: `${t.h1} | Musbak Academy`, description: t.sub });
}

export default async function RegisterPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang = raw;
  const t = pageCopy[lang];
  const courses = listCourses(lang).map((course) => ({ id: course.id, name: course.name, group: course.group }));

  return (
    <>
      <Navbar />
      <main className="mx-auto w-full max-w-4xl px-5 pb-24 pt-28 lg:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#72CFFF]">{t.eyebrow}</p>
        <h1 className="mt-3 text-4xl font-bold leading-tight text-white sm:text-5xl">{t.h1}</h1>
        <p className="mt-4 max-w-2xl text-lg text-white/70">{t.sub}</p>
        <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-[#9EDcFF]">
          {t.trial}
        </p>

        <section className="mt-10 rounded-3xl border border-line bg-white p-6 shadow-xl shadow-black/10 sm:p-9">
          <RegisterForm lang={lang} courses={courses} />
        </section>
      </main>
      <Footer />
      <WhatsAppFloat />
    </>
  );
}
