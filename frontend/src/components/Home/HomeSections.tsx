import { useState } from "react";
import { ArrowUpRight, Check, ChevronDown, GraduationCap, Languages, Presentation } from "lucide-react";
import { Link } from "react-router";

const captionExamples = {
  en: { label: "English", text: "Today we’ll learn how light helps plants grow." },
  hi: { label: "हिन्दी", text: "आज हम सीखेंगे कि रोशनी पौधों को बढ़ने में कैसे मदद करती है।" },
} as const;

const audiences = [
  {
    Icon: GraduationCap,
    title: "For students",
    description: "Keep up with the lesson and come back to it when you need to.",
    items: ["See your upcoming classes", "Use captions or translated audio during class", "Revisit recordings when available"],
    href: "/signup",
    action: "Create a student account",
  },
  {
    Icon: Presentation,
    title: "For teachers",
    description: "Plan a class, teach it live, and see who took part.",
    items: ["Schedule a one-time or recurring class", "Teach with screen sharing and a whiteboard", "Review attendance and download available recordings"],
    href: "/login",
    action: "Sign in as a teacher",
  },
];

const questions = [
  {
    question: "Do I need an account to join a room?",
    answer: "You can enter a room code as a guest. An account gives you access to your class schedule. If your teacher sent a protected class link, you may also need the class password.",
  },
  {
    question: "Where do I change the classroom language?",
    answer: "In the live classroom, open Language. You can turn on captions, choose English to Hindi or Hindi to English, and switch between translated and original audio.",
  },
  {
    question: "Can I watch a class after it ends?",
    answer: "Open Schedule and choose Past classes to look for a recording. You can download a recording when one is available to you.",
  },
  {
    question: "How do I get a teacher account?",
    answer: "Use the teacher invitation link shared with you. If you already have a teacher account, sign in to schedule or start a class.",
  },
];

export function LanguagePreview() {
  const [language, setLanguage] = useState<keyof typeof captionExamples>("hi");

  return (
    <section className="landing-wrap landing-split" aria-labelledby="language-title">
      <div>
        <h2 id="language-title" className="landing-section-title">Stay with the lesson in the language you prefer.</h2>
        <p className="mt-4 max-w-md text-base leading-relaxed text-secondary">
          In a live class, open <strong>Language</strong> to read translated captions or hear the lesson in English or Hindi. You can switch back to the original audio at any point.
        </p>
      </div>
      <div className="studio landing-caption-preview rounded-panel border border-line bg-surface p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-ink"><Languages size={19} className="text-accent-text" aria-hidden="true" /> Caption example</h3>
          <div className="inline-flex gap-1 rounded-xl border border-line bg-canvas p-1" aria-label="Example caption language" role="group">
            {(["en", "hi"] as const).map((option) => (
              <button
                key={option}
                type="button"
                lang={option}
                aria-pressed={language === option}
                onClick={() => setLanguage(option)}
                className="min-h-9 rounded-lg px-3 text-sm font-semibold text-secondary hover:bg-hover aria-pressed:bg-hover aria-pressed:text-ink"
              >
                {captionExamples[option].label}
              </button>
            ))}
          </div>
        </div>
        <p aria-live="polite" aria-atomic="true" className="mt-5 grid min-h-28 place-items-center rounded-xl bg-canvas p-4 text-center text-lg font-semibold leading-relaxed text-ink sm:text-xl" lang={language}>
          {captionExamples[language].text}
        </p>
      </div>
    </section>
  );
}

export function AudienceSection() {
  return (
    <section id="get-started" className="landing-features scroll-mt-4" aria-labelledby="audiences-title">
      <div className="landing-wrap py-12 sm:py-16">
        <h2 id="audiences-title" className="landing-section-title">A place to learn and a place to teach.</h2>
        <div className="mt-7 grid gap-4 md:grid-cols-2">
          {audiences.map(({ Icon, title, description, items, href, action }) => (
            <article key={title} className="ui-card flex flex-col items-start p-5 sm:p-7">
              <span className="mb-4 grid size-11 place-items-center rounded-xl bg-soft text-accent-text"><Icon size={22} aria-hidden="true" /></span>
              <h3 className="font-display text-2xl font-extrabold tracking-tight">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{description}</p>
              <ul className="mb-6 mt-4 space-y-2.5 text-sm text-secondary">
                {items.map((item) => <li key={item} className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-accent-text" aria-hidden="true" /> {item}</li>)}
              </ul>
              <Link to={href} className="ui-button ui-button-secondary mt-auto">{action} <ArrowUpRight size={16} aria-hidden="true" /></Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HomeFaq() {
  return (
    <section id="faq" className="landing-features scroll-mt-4" aria-labelledby="faq-title">
      <div className="landing-wrap landing-split items-start">
        <h2 id="faq-title" className="landing-section-title">Frequently asked questions</h2>
        <div className="space-y-2.5">
          {questions.map(({ question, answer }) => (
            <details key={question} className="ui-card group">
              <summary className="flex min-h-14 list-none items-center justify-between gap-3 rounded-panel px-4 py-3.5 text-sm font-bold text-ink sm:px-5 [&::-webkit-details-marker]:hidden">
                {question}
                <ChevronDown size={18} className="shrink-0 text-accent-text transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="px-4 pb-4 text-sm leading-relaxed text-muted sm:px-5">{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
