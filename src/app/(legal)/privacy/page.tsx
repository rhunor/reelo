import { SUPPORT_EMAIL, SUPPORT_PHONES } from "@/lib/contact-info";

export const metadata = { title: "Privacy Policy — Reallow" };

// Reallow Limited's Privacy Policy, word for word as supplied on 3 December 2026. The document
// ended mid-sentence at 13.10, so the end of that sentence and the contact section were added.
const EFFECTIVE = "December 3, 2026";

type Block = string | { heading: string } | { list: string[] };

const SECTIONS: { title: string; blocks: Block[] }[] = [
  { title: "1. Introduction", blocks: [
    "Reallow Limited (“Reallow”, “we”, “us” or “our”) is committed to protecting the privacy and personal information of individuals who access or use its website, mobile application and related services (collectively referred to as the “Platform”).",
    "This Privacy Policy explains how Reallow collects, receives, uses, stores, processes, shares and protects personal data obtained from individuals in connection with their use of the Platform and the services provided by Reallow.",
    "Reallow recognises the importance of personal data protection and is committed to processing personal data in a fair, lawful, transparent and secure manner in accordance with the Nigeria Data Protection Act 2023 (“NDPA”), the Nigeria Data Protection Commission’s applicable General Application and Implementation Directive 2025 (“GAID”), and other applicable data protection laws.",
    "By accessing or using the Platform, submitting information, creating an account, listing a property, applying for a property, booking an inspection or making a payment through the Platform, you acknowledge that you have been provided with this Privacy Policy.",
    "Where consent is the applicable lawful basis for processing, Reallow will obtain your consent in accordance with applicable law. Accessing or using the Platform shall not, by itself, be treated as consent to every form of personal data processing described in this Policy.",
  ] },
  { title: "2. Scope and Application", blocks: [
    "This Privacy Policy applies to all individuals whose personal data is collected or processed by Reallow in connection with its services, including:",
    { list: [
      "Property owners and prospective property owners;",
      "Property representatives, agents and persons authorised to manage or market properties;",
      "Prospective tenants, purchasers and other applicants;",
      "Users who create or maintain accounts on the Platform;",
      "Individuals who communicate with Reallow, submit enquiries or complaints, or request assistance; and",
      "Other individuals whose personal data is provided to Reallow in connection with a property listing, verification exercise or transaction.",
    ] },
    "This Policy applies to personal data collected directly from individuals, obtained from authorised representatives, generated through the use of the Platform or received from relevant third-party service providers and other lawful sources.",
  ] },
  { title: "3. Personal Data We Collect", blocks: [
    "Depending on the nature of the services requested and the individual’s relationship with Reallow, we may collect and process the following categories of personal data:",
    { heading: "3.1 Identification and Personal Information" },
    "This may include:",
    { list: [
      "Full names and other identifying details;",
      "Date of birth;",
      "Nationality, where relevant;",
      "National Identification Number (NIN), where lawfully required;",
      "Driver’s licence, international passport or other acceptable identification documents;",
      "Profile photographs and other identification images; and",
      "Identity verification information and verification results.",
    ] },
    { heading: "3.2 Contact Information" },
    "This may include:",
    { list: [
      "Telephone and mobile numbers;",
      "Email addresses;",
      "Residential or correspondence addresses; and",
      "Other contact details supplied during registration or communication with Reallow.",
    ] },
    { heading: "3.3 Property and Transaction Information" },
    "Where an individual lists, manages, applies for or enters into a property transaction through the Platform, Reallow may collect:",
    { list: [
      "Property addresses and descriptions;",
      "Property photographs and videos;",
      "Ownership, title and other property-related documents;",
      "Evidence of authority to list, manage, lease or sell a property;",
      "Rental, purchase and other transaction details;",
      "Property inspection records;",
      "Applications, enquiries and negotiation records;",
      "Tenancy agreements and other transaction documentation; and",
      "Information relating to property handover and completion.",
    ] },
    { heading: "3.4 Financial and Payment Information" },
    "Where payments are made or facilitated through the Platform, Reallow may collect:",
    { list: [
      "Bank account names and account numbers where required for payment or disbursement;",
      "Payment confirmations and transaction references;",
      "Information relating to inspection fees, rent, caution fees and service charges;",
      "Refund requests and payment records; and",
      "Other financial information reasonably necessary to facilitate or document a transaction.",
    ] },
    "Payment card details and other sensitive payment credentials may be collected and processed by third-party payment service providers rather than directly by Reallow, depending on the payment arrangement.",
    { heading: "3.5 Communication and Support Information" },
    "This may include:",
    { list: [
      "Messages, enquiries and correspondence sent to Reallow;",
      "Complaints, feedback and reports;",
      "Records of communications relating to inspections and transactions;",
      "Information submitted in connection with suspected fraud or disputes; and",
      "Supporting documents provided during investigations or customer support requests.",
    ] },
    { heading: "3.6 Technical and Platform Usage Information" },
    "When individuals access or use the Platform, Reallow may collect certain technical information, including:",
    { list: [
      "Internet Protocol (IP) addresses;",
      "Device type and operating system;",
      "Browser information;",
      "Login and access records;",
      "Platform activity and usage information;",
      "Security logs and technical identifiers; and",
      "Information collected through cookies or similar technologies, where applicable.",
    ] },
    "Reallow will only collect information that is reasonably necessary for specified and legitimate purposes and will handle such information in accordance with applicable data protection requirements.",
  ] },
  { title: "4. How We Collect Personal Data", blocks: [
    "Reallow may collect personal data through the following means:",
    { list: [
      "Direct submissions: Information voluntarily supplied by individuals during account registration, property listings, applications, enquiries, inspections and transactions.",
      "Identity and property verification: Information and documents provided for identity verification, ownership confirmation and assessment of authority to transact.",
      "Platform interactions: Information generated when individuals access, navigate or use the Platform.",
      "Communications: Information received through telephone calls, emails, customer support channels and other authorised communication methods.",
      "Payment arrangements: Payment confirmations, transaction references and relevant financial information received through banks and payment service providers.",
      "Third-party sources: Information lawfully obtained from authorised property representatives, verification service providers, relevant public records and other legitimate sources where necessary for Reallow’s services.",
    ] },
    "Where personal data is obtained from a source other than the individual concerned, Reallow will provide the required privacy information in accordance with applicable law, subject to any lawful exception.",
  ] },
  { title: "5. Purposes of Personal Data Processing", blocks: [
    "Reallow processes personal data for specific and legitimate purposes connected with the operation of its Platform and provision of its services.",
    "These purposes include:",
    { list: [
      "Creating, managing and authenticating User accounts;",
      "Verifying the identity of Users and assessing the authenticity of identification documents;",
      "Reviewing property ownership documents and confirming the authority of persons listing or representing properties;",
      "Facilitating property listings, applications, enquiries and inspections;",
      "Coordinating communications and negotiations between relevant parties;",
      "Preparing, facilitating or administering property transaction documentation;",
      "Processing payments, service charges, refunds and authorised disbursements;",
      "Preventing, detecting and investigating fraud, impersonation, unauthorised transactions and other suspicious activities;",
      "Maintaining the security, integrity and functionality of the Platform;",
      "Responding to complaints, enquiries and requests for assistance;",
      "Maintaining transaction records and complying with applicable accounting, legal and regulatory obligations;",
      "Establishing, exercising or defending legal claims;",
      "Improving the performance and functionality of the Platform; and",
      "Communicating important service updates, policy changes and other relevant information.",
    ] },
    "Reallow shall not use personal data for purposes that are incompatible with the purposes for which it was collected unless such further processing is permitted by applicable law.",
  ] },
  { title: "6. Lawful Basis for Processing", blocks: [
    "Reallow will only process personal data where an appropriate lawful basis exists under the NDPA and other applicable laws.",
    "Depending on the circumstances, the lawful basis may include:",
    { heading: "6.1 Performance of a Contract" },
    "Processing may be necessary to create and administer User accounts, verify information, facilitate property transactions, coordinate inspections, process payments or perform services requested by an individual.",
    { heading: "6.2 Compliance with Legal Obligations" },
    "Reallow may process personal data where necessary to comply with applicable legal, regulatory, tax, accounting, record-keeping or other statutory obligations.",
    { heading: "6.3 Legitimate Interests" },
    "Reallow may process personal data where necessary for its legitimate business interests, including fraud prevention, Platform security, service improvement and protection of its legal and commercial interests, provided that such interests do not override the fundamental rights and freedoms of the affected individual.",
    { heading: "6.4 Consent" },
    "Where consent is required by law or relied upon as the lawful basis for processing, Reallow will obtain consent that is freely given, specific, informed and unambiguous.",
    "Individuals may withdraw consent at any time where processing is based on consent. Such withdrawal will not affect the lawfulness of processing carried out before the withdrawal.",
    { heading: "6.5 Other Lawful Grounds" },
    "Reallow may rely on any other lawful basis recognised under the NDPA where applicable to the particular processing activity.",
  ] },
  { title: "7. Disclosure and Sharing of Personal Data", blocks: [
    "Reallow does not disclose personal data indiscriminately. However, certain information may be shared with third parties where reasonably necessary for the provision of its services, the fulfilment of legal obligations or another lawful purpose.",
    "Such recipients may include:",
    { heading: "7.1 Property Owners and Representatives" },
    "Relevant information may be disclosed to property owners or authorised representatives where necessary to assess applications, coordinate inspections, facilitate negotiations or complete a property transaction.",
    { heading: "7.2 Prospective Tenants and Purchasers" },
    "Relevant property and transaction information may be shared with prospective tenants, purchasers or other authorised Users where necessary to facilitate a proposed transaction.",
    { heading: "7.3 Payment Service Providers and Financial Institutions" },
    "Reallow may share relevant payment and transaction information with banks, payment processors and other financial institutions for payment verification, collection, refunds, authorised disbursements and fraud prevention.",
    { heading: "7.4 Identity and Property Verification Providers" },
    "Relevant information may be shared with authorised verification personnel and service providers engaged to assist with identity checks, property inspections, document reviews and related verification activities.",
    { heading: "7.5 Technology and Service Providers" },
    "Reallow may engage third-party service providers to support its website, application, hosting, communications, data storage, security and other operational requirements.",
    { heading: "7.6 Professional Advisers" },
    "Personal data may be disclosed to legal practitioners, accountants, auditors, insurers and other professional advisers where reasonably necessary for the provision of professional services to Reallow or the protection of its legitimate interests.",
    { heading: "7.7 Government and Regulatory Authorities" },
    "Reallow may disclose personal data to courts, law enforcement agencies, regulatory authorities and other competent public institutions where required or authorised by law, court order or other lawful process.",
    "Reallow will take reasonable steps to ensure that third parties who process personal data on its behalf are subject to appropriate confidentiality, security and data protection obligations.",
  ] },
  { title: "8. Data Retention", blocks: [
    "Reallow will retain personal data only for as long as reasonably necessary to fulfill the purposes for which it was collected, including the provision of services, completion of transactions, dispute resolution, fraud prevention and compliance with applicable legal and regulatory obligations.",
    "The retention period may vary depending on:",
    { list: [
      "The nature and sensitivity of the personal data;",
      "The purpose for which the information was collected;",
      "Whether an account or transaction remains active;",
      "Applicable statutory, regulatory and accounting requirements;",
      "The existence of an ongoing complaint, investigation or legal dispute; and",
      "The need to establish, exercise or defend legal claims.",
    ] },
    "When personal data is no longer required, Reallow will take reasonable steps to securely delete, destroy or anonymise it in accordance with applicable law and its internal retention procedures.",
    "Deletion requests may be subject to lawful retention requirements.",
  ] },
  { title: "9. Data Security and Confidentiality", blocks: [
    "Reallow recognises the importance of protecting personal data against unauthorised access, disclosure, alteration, loss, misuse or destruction.",
    "Reallow will implement and maintain appropriate technical and organisational security measures proportionate to the nature of the personal data processed and the risks associated with its processing.",
    "Such measures may include:",
    { list: [
      "Access restrictions and appropriate authorisation procedures;",
      "Confidentiality obligations for personnel and authorised service providers;",
      "Appropriate security controls for systems and information repositories;",
      "Measures designed to prevent unauthorised access to User accounts;",
      "Secure handling and transmission of personal and transaction documents; and",
      "Periodic review of relevant security arrangements.",
    ] },
    "Notwithstanding these measures, no electronic transmission, storage system or internet-based service can be guaranteed to be completely secure.",
    "Users are responsible for maintaining the confidentiality of their login credentials and promptly notifying Reallow of suspected unauthorised access or security incidents involving their accounts.",
  ] },
  { title: "10. Personal Data Breaches", blocks: [
    "Where Reallow becomes aware of a personal data breach, it will take appropriate steps to investigate, contain, assess and mitigate the effects of the breach.",
    "Where notification is required under applicable law, Reallow will notify the Nigeria Data Protection Commission and affected individuals within the prescribed statutory periods.",
    "Reallow will also take reasonable steps to prevent a recurrence and maintain appropriate records of relevant data breaches and remedial actions.",
  ] },
  { title: "11. Cross-border Transfer of Personal Data", blocks: [
    "Where Reallow engages third-party service providers or uses technology infrastructure that involves the transfer or storage of personal data outside Nigeria, such transfer shall be carried out in accordance with the cross-border transfer requirements of the NDPA.",
    "Reallow will take reasonable steps to ensure that the receiving country, organisation or service provider provides an adequate level of protection or that another lawful basis for the transfer exists.",
    "Where applicable, appropriate contractual, technical and organisational safeguards will be adopted to protect personal data transferred outside Nigeria.",
  ] },
  { title: "12. Cookies and Similar Technologies", blocks: [
    "The Platform may use cookies and similar technologies to support its functionality, maintain security, remember User preferences, understand Platform usage and improve the overall user experience.",
    "Where such technologies are deployed, they may collect technical information relating to a User’s device, browser and interactions with the Platform.",
    "Where required by law, Reallow will obtain consent before placing or using non-essential cookies or similar tracking technologies.",
    "Users may manage or restrict cookies through their browser settings, although disabling certain cookies may affect the availability or functionality of parts of the Platform.",
  ] },
  { title: "13. Rights of Data Subjects", blocks: [
    "Subject to the conditions, limitations and exceptions prescribed by applicable law, individuals whose personal data is processed by Reallow have the following rights:",
    { heading: "13.1 Right to Information" },
    "The right to receive clear and transparent information concerning the collection and processing of their personal data.",
    { heading: "13.2 Right of Access" },
    "The right to request confirmation as to whether Reallow processes their personal data and, where applicable, obtain access to such information.",
    { heading: "13.3 Right to Rectification" },
    "The right to request the correction or completion of inaccurate, incomplete or misleading personal data.",
    { heading: "13.4 Right to Erasure" },
    "The right to request the deletion of personal data in circumstances permitted by applicable law.",
    { heading: "13.5 Right to Restriction of Processing" },
    "The right to request that the processing of personal data be restricted in circumstances recognised by applicable law.",
    { heading: "13.6 Right to Object" },
    "The right to object to certain processing activities, including processing based on legitimate interests or direct marketing, where applicable.",
    { heading: "13.7 Right to Withdraw Consent" },
    "The right to withdraw consent where personal data is processed on the basis of consent.",
    { heading: "13.8 Right to Data Portability" },
    "The right to receive personal data supplied to Reallow in a structured, commonly used and machine-readable format, and to request its transmission to another data controller where the statutory requirements are satisfied.",
    { heading: "13.9 Rights Relating to Automated Decision-Making" },
    "The right not to be subject to decisions based solely on automated processing, including profiling, where such decisions produce legal or similarly significant effects, except where a lawful exception applies.",
    { heading: "13.10 Right to Lodge a Complaint" },
    "The right to lodge a complaint with the Nigeria Data Protection Commission.",
  ] },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-16">
      <p className="text-sm font-medium text-foreground/60">Reallow Limited</p>
      <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
      <p className="mt-2 text-sm text-foreground/50">
        Effective date: {EFFECTIVE} · Last updated: {EFFECTIVE}
      </p>

      <div className="mt-8 flex flex-col gap-6 text-sm leading-relaxed text-foreground/80">
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h2 className="font-display text-lg font-semibold text-foreground">{section.title}</h2>
            <div className="mt-2 flex flex-col gap-2">
              {section.blocks.map((block, i) => {
                if (typeof block === "string") return <p key={i}>{block}</p>;
                if ("heading" in block) {
                  return (
                    <h3 key={i} className="mt-2 font-semibold text-foreground">
                      {block.heading}
                    </h3>
                  );
                }
                return (
                  <ol key={i} className="list-[lower-alpha] space-y-1 pl-6">
                    {block.list.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ol>
                );
              })}
            </div>
          </section>
        ))}
        <section>
          <h2 className="font-display text-lg font-semibold text-foreground">14. Contact Us</h2>
          <p className="mt-2">
            For questions about this Privacy Policy, or to exercise any of your rights, contact Reallow at{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
              {SUPPORT_EMAIL}
            </a>{" "}
            or{" "}
            <a href={`tel:${SUPPORT_PHONES[0]}`} className="underline">
              {SUPPORT_PHONES[0]}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
