import { Link } from 'react-router-dom';
import { CompanyDetails, ContactEmail, LegalNotice, LegalPage, LegalSection } from '../components/legal/LegalPage';
import { COMPANY_NAME, COMPANY_URL } from '../lib/company';
import type { Product } from '../lib/company';

export default function Terms({ product = 'tutormina' }: { product?: Product }) {
  const schools = product === 'schools';
  const site = schools ? 'TutorMina Schools' : 'TutorMina';

  return (
    <LegalPage title="Terms and Conditions">
      <LegalNotice>
        <h2>Important: please read this first</h2>
        <p>These terms limit our legal responsibility to you and ask you to accept certain risks. In short:</p>
        <ul>
          <li><strong>Tutors and coaches who advertise on TutorMina are independent contractors.</strong> They do not work for us, and we are not responsible for what they do or fail to do.</li>
          <li><strong>We do what we reasonably can to verify professionals, but we cannot guarantee that what they tell us is true.</strong> We are not liable if a professional lies to us or misleads us and we do not detect it.</li>
          <li><strong>You use the platform at your own risk,</strong> including the risk of data breaches, costs and losses, as far as the law allows (section 7).</li>
          <li><strong>{schools ? 'Fees and refunds between you and any tutor, coach or school are between you and them' : 'We do not collect session fees, so we do not pay refunds for sessions'}</strong> (section 6).</li>
        </ul>
        <p>Nothing in these terms takes away rights that South African law does not allow us to take away.</p>
      </LegalNotice>

      <LegalSection title="1. Who we are and what these terms cover">
        <p>
          {site} is operated by <a href={COMPANY_URL} target="_blank" rel="noopener noreferrer">{COMPANY_NAME}</a> (&ldquo;From B 2 C&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). &ldquo;The platform&rdquo; means the {site} website and everything offered through it.
        </p>
        <p>
          By creating an account or using the platform you agree to these terms and confirm that you have read our <Link to="/privacy">Privacy Policy</Link>. If you do not agree, please do not use the platform.
        </p>
        <p>
          If you are under 18, you may use the platform only with the permission of your parent or legal guardian, who must accept these terms for you and supervise your use.{schools && ' Where a school creates an account for a learner, the school confirms that it has the consent or other legal basis it needs to do so.'}
        </p>
        {schools && (
          <p>
            If you register a school, you confirm that you are authorised to act for that school and to accept these terms on its behalf.
          </p>
        )}
      </LegalSection>

      <LegalSection title="2. What the platform does">
        {schools ? (
          <>
            <p>
              TutorMina Schools gives schools online tools for administration, classes, coursework, resources, results and communication. Each school runs its own workspace. The school decides who gets access, what is uploaded and what is shared with learners and parents.
            </p>
            <p>
              We provide the software only. We are not a school, we do not provide teaching, and we do not supervise learners or staff. The accuracy of marks, reports, notices and other content is the responsibility of the school and the person who captured it.
            </p>
          </>
        ) : (
          <p>
            TutorMina is an online place where tutors and coaches (&ldquo;professionals&rdquo;) advertise their services, and where students and clients can find, contact and book them. We also provide tools such as messaging, calendars, video sessions, file sharing and AI features. We do not provide tutoring or coaching ourselves, and we are not a party to the agreement between you and a professional.
          </p>
        )}
      </LegalSection>

      <LegalSection title="3. Tutors and coaches are independent contractors">
        <LegalNotice>
          <p>
            <strong>Every tutor and coach who advertises on TutorMina is an independent contractor.</strong> Their only association with the platform is that they advertise their services on it and may use its tools to deliver those services. They are not employees, agents, partners, representatives or franchisees of From B 2 C or TutorMina, and they have no authority to act or make promises for us.
          </p>
          <p>
            Professionals set their own prices, hours, methods and content. They are responsible for their own work, conduct, qualifications, registrations, insurance and taxes.
          </p>
          {schools && (
            <p>
              <strong>Teachers, coaches and other staff who use a school&rsquo;s workspace are appointed by that school, not by us.</strong> The school is responsible for appointing, checking and supervising them, including any checks the law requires for people who work with children.
            </p>
          )}
        </LegalNotice>
      </LegalSection>

      <LegalSection title={schools ? '4. Verification of schools and professionals' : '4. Verification of professionals'}>
        <LegalNotice>
          <p>
            We take reasonable steps to check the profile, qualifications and other details that {schools ? 'schools and professionals' : 'professionals'} give us. These checks rely on information and documents supplied by them and by others. <strong>Approval, a badge or a listing on the platform is not a guarantee, recommendation or endorsement.</strong>
          </p>
          <p>
            <strong>As far as the law allows, we are not liable if a {schools ? 'school or professional' : 'professional'} lies to us, gives us false, forged, incomplete or outdated information, or misleads us in any other way, and we do not detect it.</strong>
          </p>
          <p>
            Please make your own enquiries before you deal with anyone. Ask for original certificates, references, identity documents and any police clearance or child-protection checks that matter to you. A parent or guardian should supervise sessions with children.
          </p>
        </LegalNotice>
        <p>If you believe someone has given false information or behaved badly, tell us at <ContactEmail />. We may suspend or remove them while we look into it.</p>
      </LegalSection>

      <LegalSection title="5. Your responsibilities">
        <p>You agree to:</p>
        <ul>
          <li>give true and current information, and keep your login details private;</li>
          <li>treat others with respect, and never harass, exploit, discriminate against or endanger anyone, especially a child;</li>
          <li>upload only content that you have the right to use and share;</li>
          <li>get permission from everyone involved (and from a parent or guardian for a child) before you record a session or upload a recording;</li>
          <li>not break the law, copy or scrape the platform, or try to get around its security.</li>
        </ul>
        <p>
          You keep ownership of what you upload, and you allow us to store, process and display it so that the platform can work. The platform itself, including its name, design and software, belongs to From B 2 C or its licensors.
        </p>
        <p>We may suspend or close an account that breaks these terms or puts others at risk. Where it is reasonable to do so, we will give you notice and a chance to respond.</p>
      </LegalSection>

      <LegalSection title="6. Costs, cancellations and refunds">
        {schools ? (
          <LegalNotice>
            <p>
              Any fee that a school must pay us for TutorMina Schools will be agreed with that school in writing before it is charged, together with the cancellation and refund terms that apply.
            </p>
            <p>
              <strong>School fees, extra-mural fees and payments to tutors, coaches or other third parties are not paid to us. We are not responsible for those costs, and any refund must be claimed from the person or school that was paid.</strong>
            </p>
          </LegalNotice>
        ) : (
          <LegalNotice>
            <p>
              Joining TutorMina is currently free. <strong>Fees for sessions are agreed between you and the professional and are paid directly to the professional. We do not receive, hold or control that money.</strong>
            </p>
            <p>
              <strong>As far as the law allows, we are not liable for session fees, deposits, travel or any other costs, and we do not pay refunds for sessions that are cancelled, missed, late or unsatisfactory.</strong> Any refund must be claimed from the professional who was paid.
            </p>
            <p>
              Prices, discounts, payment, cancellations and refunds are whatever you and the professional agree, and it is up to the two of you to follow up on them. Agree on these before you pay. A professional may charge only a reasonable cancellation fee, and may not charge one if the person the booking was for has died or is in hospital.
            </p>
          </LegalNotice>
        )}
        <p>
          If we introduce online payments or charge for a service of our own, we will show you the full price and the refund terms before you pay. You will keep any right to cancel or to be refunded that the Consumer Protection Act 68 of 2008 or the Electronic Communications and Transactions Act 25 of 2002 gives you. You also remain responsible for your own data, device and internet costs.
        </p>
      </LegalSection>

      <LegalSection title="7. Limitation of liability and acceptance of risk">
        <LegalNotice>
          <p>
            <strong>You use the platform at your own risk. To the fullest extent that South African law allows, From B 2 C, TutorMina, and our directors, employees and service providers are not liable for any loss, damage, injury, cost or claim of any kind, whether direct, indirect or consequential, that arises from:</strong>
          </p>
          <ul>
            <li>your use of the platform, or your not being able to use it;</li>
            <li>the acts, omissions, advice, conduct, dishonesty, negligence or misrepresentation of any tutor, coach, school, learner, parent or other user, online or in person;</li>
            <li>personal injury, illness, death, or loss of or damage to property during or because of a session, class, activity or meeting arranged through the platform;</li>
            <li>academic, career, business or personal results, or relying on content, marks, reports or AI-generated material;</li>
            <li><strong>data breaches, hacking, viruses, unauthorised access, or the loss, corruption or disclosure of data;</strong></li>
            <li><strong>fees, costs, cancelled sessions, unpaid amounts and refunds between users;</strong></li>
            <li>interruptions, errors or failures of the platform, or of internet, hosting, video, email, AI or other services supplied by third parties;</li>
            <li>events beyond our reasonable control, including load-shedding, network failure, strikes and natural disasters.</li>
          </ul>
          <p>
            <strong>If we are found liable despite this section, our total liability to you is limited, as far as the law allows, to the amount you paid to us (not to a professional or school) in the 12 months before the claim arose.</strong>
          </p>
          <p>
            <strong>You agree to cover losses and reasonable costs that we suffer because you broke the law or these terms,</strong> except to the extent that we caused them.
          </p>
        </LegalNotice>
        <p><strong>What this section does not do.</strong> It does not exclude or limit our liability for:</p>
        <ul>
          <li>our own gross negligence, fraud or intentional wrongdoing, or that of a person acting for or controlled by us;</li>
          <li>our duties, and your right to claim damages, under the Protection of Personal Information Act 4 of 2013 (POPIA);</li>
          <li>any right that the Consumer Protection Act, the Electronic Communications and Transactions Act or any other law does not allow us to exclude.</li>
        </ul>
      </LegalSection>

      <LegalSection title="8. AI features">
        <p>
          Some features use artificial intelligence to transcribe, summarise, check or create content. AI can be wrong, incomplete or out of date. Check its output before you rely on it, and do not use it as the only basis for a mark, a decision about a person, or medical, legal, financial or psychological advice.
        </p>
      </LegalSection>

      <LegalSection title="9. Availability, other websites and changes">
        <p>
          We work to keep the platform available and secure, but we provide it &ldquo;as is&rdquo; and do not promise that it will always be available or free of errors. We are not responsible for other websites that the platform links to.
        </p>
        <p>
          We may change the platform or these terms. We will publish the new version here with a new date and, if a change is significant, take reasonable steps to tell registered users before it applies. You may close your account if you do not agree.
        </p>
      </LegalSection>

      <LegalSection title="10. Complaints, disputes and governing law">
        <p>
          Please contact us first at <ContactEmail /> so that we can try to resolve the problem. {schools ? 'Raise a complaint about a school, its staff or its content with the school as well.' : 'Raise a complaint about a session with the professional as well.'} This does not stop you from approaching the National Consumer Commission, the Information Regulator, a court or any other body that can help you.
        </p>
        <p>
          The laws of the Republic of South Africa apply to these terms. If a court finds any part of them invalid, the rest stays in force.
        </p>
      </LegalSection>

      <LegalSection title="11. Contact us">
        <CompanyDetails />
      </LegalSection>
    </LegalPage>
  );
}
