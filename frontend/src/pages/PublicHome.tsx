import { ArrowDown, ArrowUpRight, CalendarDays, Captions, Video } from "lucide-react";
import { Link } from "react-router";
import { AudienceSection, HomeFaq, LanguagePreview } from "../components/Home/HomeSections.tsx";

const features = [
  {
    Icon: Video,
    title: "Teach an interactive class",
    description: "Explain with screen sharing and a shared whiteboard. Bring students into the lesson with polls, chat, and breakout rooms.",
  },
  {
    Icon: Captions,
    title: "Follow in English or Hindi",
    description: "Turn on translated captions or listen to translated audio during class. Switch back to the original audio whenever you need.",
  },
  {
    Icon: CalendarDays,
    title: "Keep track of your classes",
    description: "Find upcoming classes in your schedule and revisit available recordings. Teachers can schedule recurring sessions and review attendance.",
  },
];

export default function PublicHome() {
  return (
    <div className="landing">
      <section className="landing-wrap landing-hero" aria-labelledby="hero-title">
        <div className="landing-intro">
          <h1 id="hero-title" className="landing-headline">
            A classroom that <em>speaks your language.</em>
          </h1>
          <p className="max-w-[29rem] text-base leading-relaxed text-secondary sm:text-lg">
            ShikshaMitra brings live lessons, class schedules, and recordings together, with English and Hindi captions and translated audio.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/signup" className="ui-button ui-button-primary landing-action">
              Create an account <ArrowUpRight size={17} aria-hidden="true" />
            </Link>
            <Link to="/join" className="ui-button ui-button-secondary landing-action">
              Join with a code <ArrowDown size={17} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <figure className="landing-portrait">
          <img src="/shikshamitra-classroom.webp" alt="A student taking notes beside her laptop with headphones on" width="1280" height="960" fetchPriority="high" />
          <figcaption>
            <Captions size={23} aria-hidden="true" />
            <span><strong>English ↔ Hindi</strong><small>Translated audio and captions</small></span>
          </figcaption>
        </figure>
      </section>

      <section id="classroom" className="landing-features scroll-mt-5" aria-labelledby="features-title">
        <div className="landing-wrap py-12 sm:py-16">
          <h2 id="features-title" className="landing-section-title">Built around the live lesson.</h2>
          <ul className="mt-7 grid gap-4 md:grid-cols-3">
            {features.map(({ Icon, title, description }) => (
              <li key={title} className="ui-card p-5 sm:p-6">
                <span className="grid size-10 place-items-center rounded-xl bg-soft text-accent-text"><Icon size={20} aria-hidden="true" /></span>
                <h3 className="mt-4 font-display text-lg font-extrabold tracking-tight">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{description}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <LanguagePreview />
      <AudienceSection />

      <div className="landing-wrap landing-join">
        <div className="min-w-0">
          <h2 className="landing-section-title">Have a room code?</h2>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-secondary">Enter the code your teacher shared. If you received a class link, open it directly to see your class details and join.</p>
        </div>
        <Link to="/join" className="ui-button ui-button-primary justify-self-start">Open Join Room <ArrowUpRight size={17} aria-hidden="true" /></Link>
      </div>
      <HomeFaq />
      <footer>
        <div className="landing-wrap flex flex-wrap items-center justify-between gap-3 py-6">
          <span className="font-display text-base font-extrabold tracking-tight">ShikshaMitra</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-4 text-sm font-semibold text-accent-text">
            <a href="#classroom" className="hover:underline">Classroom</a>
            <Link to="/join" className="hover:underline">Join a room</Link>
            <a href="#faq" className="hover:underline">FAQ</a>
            <Link to="/login" className="hover:underline">Sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
