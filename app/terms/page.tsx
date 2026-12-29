import type { Metadata } from 'next';
import Link from 'next/link';
import { getLlmClient } from '@/lib/llm';
import { isSupabaseConfigured } from '@/lib/storage/config';

export const metadata: Metadata = { title: 'Terms and privacy - Signal Engine' };
export const dynamic = 'force-dynamic';

const UPDATED = '28 December 2026';
const CONTACT = 'dxlinnovationlab@gmail.com';

const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr"> (opens in a new tab)</span></a>;

/** What Parallel, FRED, the Census Bureau and BLS ask of anyone who passes their data on, and what this app does with what people type. Change it when either changes. */
export default function TermsPage() {
  const accounts = isSupabaseConfigured();
  const model = getLlmClient('agent') !== null;
  const checked = !!process.env.ANTHROPIC_API_KEY?.trim();
  return (
    <>
      <header className="bar"><Link className="brand" href="/"><svg viewBox="0 0 34 20" aria-hidden="true"><rect y="6" width="20" height="8" /><circle cx="27" cy="10" r="6.500" /></svg>Signal Engine</Link></header>
      <main className="terms">
        <h1>Terms and privacy</h1>
        <p className="note">Last updated {UPDATED}</p>
        <p>These are the terms between you and Signal Engine (“we”). By looking up a name here you agree to these terms. If you do not agree, please do not use it.</p>

        <h2>What you get</h2>
        <p>You type a name or a question and get one page built from public records, web research and news headlines, with links to the sources. Fixed rules read the records. The web research is written by an AI. Where the records make no point of their own, the AI also writes the headline and suggests what to do. {checked && 'A second AI reads the finished page and warns of what looks wrong. It can miss mistakes and raise false ones. '}All of it can be wrong. Nothing here is financial, legal, employment or other professional advice.</p>

        <h2>Using it fairly</h2>
        <p>Use it for your own work or interest, and within the law. You may copy, save and share a brief for that purpose, with its source links. Do not:</p>
        <ul>
          <li>collect results automatically or in bulk, or try to get around the limits on use;</li>
          <li>sell or rent out results, or use them to build a database or a data service;</li>
          <li>use results to train or develop a machine learning model, or to build something that competes with a service we rely on;</li>
          <li>clone, take apart, probe or attack this site or the services behind it, or try to work out how those services are built;</li>
          <li>remove source names, links or notices;</li>
          <li>look up private individuals, or type private details about yourself or anyone else;</li>
          <li>use results to break the law, infringe anyone’s rights, or create infringing content;</li>
          <li>use results to make automatic decisions, without a person checking, that seriously affect other people, such as on hiring, credit, housing, insurance, health care, legal matters or benefits.</li>
        </ul>

        <h2>Web research and news headlines</h2>
        <p>The web research and most headlines come from <Out href="https://parallel.ai">Parallel</Out>, a web search and research service. What it finds for your search is primarily for your own use. Do not sell it, collect it for a data service or use it to develop AI models. Parallel keeps all rights in its service. The articles belong to their publishers.</p>
        <p>Parallel finds and writes results with artificial intelligence and does not check or guarantee them. They can be wrong, incomplete or out of date, and others may see similar ones. We keep only findings that link to a page. We do not check that the page says the same. Open it before you rely on a finding or a headline.</p>

        <h2>Public data</h2>
        <p>By using Signal Engine you also agree to be bound by the <Out href="https://fred.stlouisfed.org/docs/api/terms_of_use.html">FRED® API Terms of Use</Out>. Some FRED® series belong to others and need their permission for anything beyond personal use.</p>
        <p>Do not use Census Bureau figures, alone or combined with other data, to identify a person, household, business or other entity, and do not publish them in a way that does. If you identify one by accident, do not use it, and tell the Census Bureau on +1 301-763-6440.</p>
        <p>This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.</p>
        <p>Clinical trial facts come from <Out href="https://clinicaltrials.gov">ClinicalTrials.gov</Out>, a service of the U.S. National Library of Medicine. We count and shorten them. The current record is on that site. Recall facts come from <Out href="https://open.fda.gov">openFDA</Out>, the Consumer Product Safety Commission and the National Highway Traffic Safety Administration. Do not use either to make decisions about health, care or safety. Read the official record.</p>
        <p>Lobbying facts come from the public reports at <Out href="https://lda.gov">LDA.gov</Out>. The Senate and the House cannot vouch for what is made of the data after it was retrieved from there. No agency named here has reviewed or approved this site.</p>
        <p>Descriptions from Wikipedia are shared under <Out href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Out>.</p>

        <h2>No guarantees</h2>
        <p>Signal Engine, and the services and data behind it, are provided “as is”, without warranties of any kind, including fitness for a purpose, accuracy and non-infringement. It may be wrong, slow or unavailable, and we may change or stop it at any time. Check the linked source before you act on anything.</p>
        <p>Signal Engine is free. As far as the law allows, neither we nor the services we rely on, Parallel included, are liable for any loss that comes from using it, direct or indirect, including lost profit, business, data or goodwill. Nothing here limits rights or liability that the law does not allow to be limited.</p>

        <h2>Your privacy</h2>
        <ul>
          <li><strong>What you type.</strong> Our server uses it to work out which name or topic you mean. {model && 'An AI model provider may read it for that purpose. '}It then sends the name or topic, and your question if you typed one, to Parallel. {checked && 'What you typed and the facts on the finished page also go to Anthropic, whose AI reads them to look for mistakes. '} The name or topic also goes, depending on what you look up, to Wikipedia, GitHub and these US public records: SEC company filings, USAspending, the Federal Register, LDA.gov, ClinicalTrials.gov, openFDA, the Consumer Product Safety Commission, the National Highway Traffic Safety Administration and Grants.gov. Short text may be sent exactly as you typed it, so leave out anything private. Opening a saved brief can send its name again, to look for fresh headlines. For listed companies we ask the SEC by company number. The list of software flaws under attack is downloaded whole, so nobody is told what you looked for in it.</li>
          <li><strong>Your internet address.</strong> Our server does not pass it on to these services. The one exception is GDELT, explained below.</li>
          <li><strong>What Parallel may do with it.</strong> Parallel may keep the search and its results and use them to run and improve its services, including training its AI models. See its <Out href="https://parallel.ai/privacy-policy">privacy policy</Out>.</li>
          <li><strong>GDELT.</strong> When no headlines were found, your browser may ask <Out href="https://www.gdeltproject.org">GDELT</Out>, a news index, directly. GDELT then sees your internet address and the name you looked up.</li>
          <li><strong>What we keep.</strong> {accounts ? 'Your email address, your briefs and what the app learned from them are kept in our database. Your chosen role and your sign-in stay in your browser. Removing a brief deletes every brief on that name and what was learned from them.' : 'We have no accounts and no database. Your recent briefs, your chosen role and what the app learned from earlier briefs stay in your own browser, and what it learned about a name is sent back with the next search for it. “Clear all” on the first page removes the briefs and what was learned from them. Your chosen role stays until you clear this site’s data in your browser.'} We hold replies from public sources {accounts ? 'in our database' : 'in our server’s memory'} for a while to save requests, but never Parallel’s.</li>
          <li><strong>Hosting.</strong> The site runs on Vercel, which handles your internet address and basic request details to deliver and protect it. Our server also holds your address in working memory, not on disk, to limit how many searches one visitor can make. See <Out href="https://vercel.com/legal/privacy-policy">Vercel’s privacy policy</Out>.</li>
          <li><strong>No tracking.</strong> We use no advertising or analytics cookies, and we do not sell your data.</li>
        </ul>

        <h2>Changes and contact</h2>
        <p>We may update these terms. The date at the top shows the latest version, and it applies to searches made after that date. Questions, or a request about your data: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
      </main>
    </>
  );
}
