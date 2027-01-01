import { Link } from 'react-router-dom';
import { CompanyDetails, ContactEmail, LegalNotice, LegalPage, LegalSection } from '../components/legal/LegalPage';
import { COMPANY_NAME, COMPANY_URL } from '../lib/company';
import type { Product } from '../lib/company';

export default function Privacy({ product = 'tutormina' }: { product?: Product }) {
  const schools = product === 'schools';
  const site = schools ? 'TutorMina Schools' : 'TutorMina';

  return (
    <LegalPage title="Privacy Policy">
      <LegalSection title="1. Who we are">
        <p>
          {site} is operated by <a href={COMPANY_URL} target="_blank" rel="noopener noreferrer">{COMPANY_NAME}</a> (&ldquo;we&rdquo;, &ldquo;us&rdquo;). This policy explains how we handle personal information under the Protection of Personal Information Act 4 of 2013 (POPIA). For any privacy question or request, email <ContactEmail />.
        </p>
        {schools ? (
          <p>
            <strong>Schools and us.</strong> Each school decides which learner, parent and staff information it puts on TutorMina Schools and why. For that information the school is the &ldquo;responsible party&rdquo; under POPIA, and we process it for the school as its &ldquo;operator&rdquo;. We are the responsible party for school applications, account security and the running of the website.
          </p>
        ) : (
          <p>
            Tutors and coaches are independent contractors. When a professional keeps or uses your information for their own work, such as their own notes or records, they are responsible for it themselves.
          </p>
        )}
      </LegalSection>

      <LegalSection title="2. Information we collect">
        {schools ? (
          <ul>
            <li><strong>School applications:</strong> school name, EMIS or registration number, address, contact details, registration certificate, and the administrator&rsquo;s name, photo, contact details and ID or passport number.</li>
            <li><strong>Staff and parents:</strong> name, username, contact details, role, and links to classes or learners.</li>
            <li><strong>Learners:</strong> name, date of birth if the school captures it, grade, classes and teams, parent contact details, coursework, marks and reports.</li>
            <li><strong>Content:</strong> messages, notices, files and other material that users add.</li>
            <li><strong>Lesson recordings and AI notes:</strong> audio that a teacher or coach chooses to record in a class, which may include learners&rsquo; voices, and the transcripts, notes and AI insights that users create from recordings or documents.</li>
            <li><strong>Technical information:</strong> IP address, device and browser details, sign-in records and pages visited.</li>
          </ul>
        ) : (
          <ul>
            <li><strong>Account information:</strong> name, email address, role and, if you choose to sign in with Google, basic details from your Google account.</li>
            <li><strong>Student and client information:</strong> details you add to your profile, such as grade, school, field of study or occupation. For a student under 18, we also collect the name, email address and consent of a parent or guardian.</li>
            <li><strong>Professional information:</strong> photo, qualifications and supporting documents, work history, references and their contact details, rates, availability and social media links.</li>
            <li><strong>Activity and content:</strong> bookings, messages, files, profile visits, session recordings, transcripts, notes and AI summaries.</li>
            <li><strong>Technical information:</strong> IP address, device and browser details, sign-in records and pages visited.</li>
          </ul>
        )}
        <p>
          We get this information from you, {schools ? 'from your school, ' : 'from professionals you work with, '}and from your use of the platform. Giving it to us is voluntary, but we cannot open an account or provide some features without it. If you give us someone else&rsquo;s information, such as a referee&rsquo;s, you must have their permission or another lawful reason.
        </p>
      </LegalSection>

      <LegalSection title="3. Why we use it">
        <ul>
          <li>to create and manage accounts, and to verify {schools ? 'schools and administrators' : 'professionals'};</li>
          <li>{schools ? 'to provide classes, resources, results, reports and messaging to the school' : 'to show professional profiles, and to run bookings, messages, video sessions and file sharing'};</li>
          <li>to provide AI features that you choose to use;</li>
          <li>to send service messages, answer questions and handle complaints;</li>
          <li>to keep the platform secure, fix problems and understand how it is used;</li>
          <li>to meet our legal duties and protect legal rights.</li>
        </ul>
        <p>We do this because it is needed to provide the service you asked for, because the law requires it, because you agreed, or because we or others have a legitimate interest that does not override your rights. We do not sell personal information.</p>
      </LegalSection>

      <LegalSection title="4. Children">
        <p>
          A child is anyone under 18. POPIA gives children&rsquo;s information extra protection, and it may generally be processed only with the consent of a parent, guardian or other legally competent person, or where the law otherwise allows it.
        </p>
        {schools ? (
          <p>
            The school must obtain the consent it needs, or have another lawful reason, before it adds a learner, and before a teacher or coach records a class in which learners may be heard. Parents and guardians can ask the school to show, correct or remove their child&rsquo;s information, and can contact us if they need help.
          </p>
        ) : (
          <p>
            Anyone under 18 may use TutorMina only with the consent of a parent or guardian, which we ask for when a student signs up. If you believe a child has given us information without that consent, email <ContactEmail /> and we will look into it and remove the information where required.
          </p>
        )}
      </LegalSection>

      <LegalSection title="5. Who can see or receive it">
        <ul>
          {schools ? (
            <>
              <li><strong>Your school community,</strong> according to each person&rsquo;s role. Parents see information about their own children.</li>
              <li><strong>The person who made them,</strong> for lesson recordings and AI notes. They are not shared with the school or with parents on the platform, and the person who made them can delete them at any time.</li>
              <li><strong>Our administrators,</strong> when they review an application, give support or look into a problem.</li>
            </>
          ) : (
            <>
              <li><strong>The public,</strong> who can see an approved professional&rsquo;s directory profile.</li>
              <li><strong>People you deal with,</strong> such as the professional you book or message. Professionals can also see which signed-in members viewed their profile.</li>
              <li><strong>Anyone who has the link to a shared file.</strong> Do not upload highly sensitive documents, and share links with care.</li>
              <li><strong>Our administrators,</strong> when they review an application, give support or look into a problem.</li>
            </>
          )}
          <li><strong>Service providers</strong> that help us run the platform: Netlify (website hosting), Supabase (database, sign-in and file storage), Hugging Face (application hosting), Resend (email), Daily (video), Groq, Deepgram and AssemblyAI (AI and transcription), Serper (web search for AI fact-checking), and Google (sign-in, fonts and analytics). A provider receives information only when the feature it supports is used.</li>
          <li><strong>Authorities, advisers or a buyer of our business,</strong> where the law requires or allows it.</li>
        </ul>
      </LegalSection>

      <LegalSection title="6. Information sent outside South Africa">
        <p>
          Our service providers store and process information in other countries, including in Europe and the United States. Some of those countries have different privacy laws. We transfer information only where POPIA allows it, for example where the provider is bound by law or contract to protect it properly, where the transfer is needed to provide the service you asked for, or where you have agreed.
        </p>
      </LegalSection>

      <LegalSection title="7. Cookies and analytics">
        <p>
          We use your browser&rsquo;s storage to keep you signed in and remember settings. We also use Google Analytics, which uses cookies to show us how the website is used. You can block or delete cookies in your browser, but you may then be signed out.
        </p>
      </LegalSection>

      <LegalSection title="8. Security, data breaches and our liability">
        <p>
          We take reasonable technical and organisational steps to protect personal information, such as encrypted connections, access rules based on roles, and automatic sign-out. If we have reasonable grounds to believe that an unauthorised person has accessed your information, we will notify the Information Regulator and{schools ? ' the school or the people affected' : ' the people affected'} as soon as reasonably possible, as POPIA requires.
        </p>
        <LegalNotice>
          <p>
            <strong>No website, app or online storage is completely secure, and you share information on the platform at your own risk. To the fullest extent that the law allows, we are not liable for loss, damage or costs caused by a data breach, hacking, unauthorised access, or the loss or disclosure of information,</strong> including where it is caused by:
          </p>
          <ul>
            <li>criminals or other people beyond our reasonable control;</li>
            <li>you, such as by sharing a password or a file link;</li>
            <li>a tutor, coach, school or other user, or a third-party service provider.</li>
          </ul>
          <p>
            <strong>This does not take away your rights under POPIA,</strong> including your right to complain to the Information Regulator or to claim damages in court, and it does not exclude liability for our gross negligence or intentional wrongdoing.
          </p>
        </LegalNotice>
      </LegalSection>

      <LegalSection title="9. How long we keep it">
        <p>
          We keep personal information only for as long as we need it for the purposes in this policy, {schools ? 'to follow the school’s instructions, ' : ''}to meet legal duties or to deal with disputes. After that we delete it or remove details that identify you. Copies in backups may take longer to clear.
        </p>
      </LegalSection>

      <LegalSection title="10. Your rights">
        <p>You may ask us to:</p>
        <ul>
          <li>confirm whether we hold your information, and give you access to it;</li>
          <li>correct, update or delete it;</li>
          <li>stop using it, where you object on reasonable grounds or withdraw your consent;</li>
          <li>stop sending you direct marketing.</li>
        </ul>
        <p>
          Email <ContactEmail />. We may need to confirm your identity first.{schools && ' If your school holds the information, we may refer your request to the school.'} Some requests may be limited by law, and some features may stop working if we delete your information.
        </p>
        <p>You may also complain to the Information Regulator (South Africa):</p>
        <p>
          Woodmead North Office Park, 54 Maxwell Drive, Woodmead, Johannesburg, 2191<br />
          Telephone: 010 023 5200<br />
          Email: <a href="mailto:POPIAComplaints@inforegulator.org.za">POPIAComplaints@inforegulator.org.za</a><br />
          Website: <a href="https://inforegulator.org.za" target="_blank" rel="noopener noreferrer">inforegulator.org.za</a>
        </p>
      </LegalSection>

      <LegalSection title="11. Changes and contact">
        <p>
          We may update this policy. The latest version and its date will always be on this page, and we will take reasonable steps to tell registered users about significant changes. Please read it together with our <Link to="/terms">Terms and Conditions</Link>.
        </p>
        <CompanyDetails />
      </LegalSection>
    </LegalPage>
  );
}
