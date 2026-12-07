/**
 * Standard tasks for each kind of matter: for each matter type, the tasks
 * for each stage (keyed by the type's own stage index), each with the role
 * that usually does it — fee_earner, assistant or secretary — so it can be
 * given to the right person.
 *
 * When a matter reaches a stage, that stage's tasks are added to it
 * automatically (see src/utils/stageTasks.js). A starting point, to be
 * reviewed against the firm's own procedures.
 */

// Conveyancing.
const STANDARD_TASKS = {
  Purchase: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Receive signed terms of business and payment on account", "secretary"], ["Record source of instruction / referral arrangements", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"], ["Obtain evidence of source of funds and source of wealth", "assistant"], ["Verify client's bank details by phone (cyber-fraud check)", "assistant"]],
    2: [["Request contract pack from seller's solicitors", "assistant"], ["Review draft contract, title register and title plan", "fee_earner"], ["Review Property Information Form (TA6) and Fittings & Contents Form (TA10)", "fee_earner"], ["Leasehold: review lease and Leasehold Information Form (TA7)", "fee_earner"]],
    3: [["Order local authority, water & drainage and environmental searches", "assistant"], ["Consider additional searches (coal mining, flood, chancel, highways)", "fee_earner"], ["Review search results and note issues for the report", "fee_earner"]],
    4: [["Raise pre-contract enquiries with seller's solicitors", "fee_earner"], ["Chase outstanding enquiry replies", "assistant"], ["Review enquiry replies and decide whether satisfactory", "fee_earner"]],
    5: [["Receive and review mortgage offer and special conditions", "fee_earner"], ["Check mortgage offer expiry against the proposed completion date", "fee_earner"], ["Report any issues to the lender (UK Finance Mortgage Lenders' Handbook)", "fee_earner"]],
    6: [["Send Report on Title to client", "fee_earner"], ["Obtain signed contract, transfer (TR1) and mortgage deed", "assistant"], ["Calculate SDLT and prepare completion statement", "fee_earner"]],
    7: [["Complete the pre-exchange review checklist", "fee_earner"], ["Receive deposit funds (cleared) into client account", "fee_earner"], ["Confirm buildings insurance will be in place from exchange", "fee_earner"], ["Agree completion date with all parties in the chain", "fee_earner"]],
    8: [["Exchange contracts and record time, method and formula used", "fee_earner"], ["Confirm exchange to client, estate agent and lender", "secretary"], ["Send certificate of title and request mortgage advance", "fee_earner"], ["Carry out pre-completion searches (OS1 / bankruptcy)", "assistant"]],
    9: [["Receive mortgage advance and balance of funds from client", "fee_earner"], ["Send completion monies to seller's solicitors", "fee_earner"], ["Confirm completion to client and agent; arrange release of keys", "secretary"]],
    10: [["Submit SDLT return and pay SDLT (within 14 days of completion)", "assistant"], ["Discharge any undertakings given", "fee_earner"], ["Apply to register at HM Land Registry (AP1)", "assistant"], ["Send title information document to client and lender", "secretary"]],
    11: [["Send final bill and close client ledger", "secretary"], ["Archive the file", "secretary"]],
  },
  // A sale, keyed by the sale's own stages (see the server's areas config).
  Sale: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Receive signed terms of business and payment on account", "secretary"], ["Get the memorandum of sale from the estate agent (buyer, price, buyer's solicitors)", "secretary"], ["Record any referral arrangement with the agent", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"], ["Check the client is the registered owner (and the right number of owners)", "fee_earner"], ["Ask if anyone else lives at the property (occupiers to sign the contract)", "fee_earner"]],
    2: [["Obtain official copies of the title register and plan", "assistant"], ["Send TA6, TA10 (and TA7 if leasehold) for the client to complete", "secretary"], ["Ask for building regulations, planning, guarantees and FENSA certificates", "assistant"], ["Leasehold: request the management pack from the managing agent / landlord", "assistant"], ["Check the title for restrictions, charges and anything that needs consent", "fee_earner"]],
    3: [["Draft the contract (Standard Conditions / SCPC as appropriate)", "fee_earner"], ["Send the contract pack to the buyer's solicitors", "secretary"], ["Confirm to the estate agent that the pack has gone out", "secretary"]],
    4: [["Log the buyer's enquiries as they arrive", "assistant"], ["Take the client's instructions and answer the enquiries", "fee_earner"], ["Chase any information still needed from the client or agent", "assistant"]],
    5: [["Get redemption statements for every mortgage and secured loan", "assistant"], ["Check the sale price clears all charges and costs (no shortfall)", "fee_earner"], ["Help to Buy / shared ownership: get the redemption or staircasing figures", "fee_earner"]],
    6: [["Send the contract and transfer (TR1) to the client to sign", "secretary"], ["Check the signed documents and hold them for exchange", "fee_earner"], ["Verify the client's bank details for the proceeds by phone (cyber-fraud check)", "assistant"]],
    7: [["Complete the pre-exchange review checklist", "fee_earner"], ["Agree the completion date with the buyer's solicitors and the chain", "fee_earner"], ["Confirm the client can give vacant possession on the completion date", "fee_earner"]],
    8: [["Exchange contracts and record the time, method and formula used", "fee_earner"], ["Confirm exchange to the client and estate agent", "secretary"], ["Get the final redemption figure for completion day", "assistant"], ["Prepare the completion statement and send it to the client", "fee_earner"], ["Answer the buyer's requisitions on title (TA13)", "fee_earner"]],
    9: [["Receive the completion money from the buyer's solicitors", "fee_earner"], ["Redeem the mortgage(s) on completion day", "fee_earner"], ["Authorise release of the keys and confirm completion to the client", "fee_earner"]],
    10: [["Send the discharge (DS1 / ED) or undertaking evidence to the buyer's solicitors", "assistant"], ["Pay the estate agent's invoice", "secretary"], ["Send the net sale proceeds to the client's verified account", "fee_earner"], ["Discharge any undertakings given", "fee_earner"]],
    11: [["Send final bill and close the client ledger", "secretary"], ["Archive the file", "secretary"]],
  },
  Remortgage: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Receive signed terms of business", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"], ["Verify client's bank details by phone (cyber-fraud check)", "assistant"]],
    2: [["Obtain official copies of the title register and plan", "assistant"], ["Check title for restrictions and other charges", "fee_earner"]],
    3: [["Order searches, or search indemnity insurance where the lender allows", "assistant"]],
    5: [["Receive and review mortgage offer and special conditions", "fee_earner"], ["Obtain redemption statement from the existing lender", "assistant"]],
    6: [["Report to the lender / send certificate of title", "fee_earner"], ["Obtain signed mortgage deed", "assistant"]],
    9: [["Draw down the new mortgage advance", "fee_earner"], ["Redeem the existing mortgage", "fee_earner"], ["Account to client for any surplus funds", "fee_earner"]],
    10: [["Apply to register the new charge at HM Land Registry (AP1 with DS1)", "assistant"], ["Send title information document to client and lender", "secretary"]],
    11: [["Send final bill and close client ledger", "secretary"], ["Archive the file", "secretary"]],
  },
};

// Wills, Trusts & Probate — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  Will: {
    0: [["Send client care letter, terms of business and fee", "secretary"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Take instructions: family, assets, executors, guardians, gifts and residue", "fee_earner"], ["Consider capacity and undue influence; see the client alone", "fee_earner"], ["Record any foreign assets, business or agricultural property, and existing wills", "fee_earner"], ["Advise on IHT, nil-rate bands and lifetime gifts", "fee_earner"]],
    3: [["Draft the will", "fee_earner"], ["Send draft will with explanatory letter", "secretary"]],
    4: [["Agree amendments and finalise the will", "fee_earner"], ["Book signing appointment with two independent witnesses", "secretary"]],
    5: [["Supervise signing; check attestation clause, dates and witness details", "fee_earner"], ["Check no witness or witness's spouse is a beneficiary", "fee_earner"]],
    6: [["Record the original in the will register and place in safe custody", "assistant"], ["Send client a copy and storage certificate", "secretary"], ["Register the will with Certainty (National Will Register) if instructed", "assistant"]],
    7: [["Send final bill and close the file", "secretary"]],
  },
  "Lasting power of attorney": {
    0: [["Send client care letter, terms of business and fee", "secretary"]],
    1: [["Verify donor's identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Take instructions: LPA types, attorneys, replacements, joint / several, preferences and instructions", "fee_earner"], ["Confirm donor has capacity; consider a medical opinion if in doubt", "fee_earner"], ["Agree certificate provider and people to notify", "fee_earner"]],
    3: [["Prepare LPA forms (LP1F / LP1H)", "assistant"], ["Send drafts to the donor to approve", "secretary"]],
    4: [["Donor signs, then certificate provider, then attorneys (each witnessed)", "fee_earner"], ["Check every page and signing order before submission", "fee_earner"]],
    5: [["Send application and fee (or exemption / remission form) to the OPG", "assistant"], ["Diary to chase the OPG if no registration within 20 weeks", "assistant"]],
    6: [["Receive registered LPA; make certified copies", "assistant"], ["Send registered LPA and copies to donor / attorneys; keep original in safe custody if instructed", "secretary"]],
    7: [["Send final bill and close the file", "secretary"]],
  },
  "Probate / estate administration": {
    0: [["Send client care letter, terms of business and costs estimate to the executors", "secretary"], ["Obtain death certificate and original will (and any codicils)", "assistant"]],
    1: [["Verify executors' identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Notify banks, building societies, pension and insurers of the death; request date-of-death values", "assistant"], ["Tell Us Once / DWP; cancel passport, licence and benefits", "secretary"], ["Secure and insure the property; arrange valuation", "fee_earner"], ["Search for other wills; Certainty search if appropriate", "assistant"], ["Record all assets and liabilities in the estate register", "assistant"]],
    3: [["Value the estate and decide excepted estate or IHT400", "fee_earner"], ["Check lifetime gifts in the 7 years before death", "fee_earner"], ["Claim transferable nil-rate band / residence nil-rate band where available", "fee_earner"], ["Pay IHT (before the end of the 6th month after death to avoid interest)", "fee_earner"]],
    4: [["Prepare probate application and statement of truth for the executors", "fee_earner"], ["Submit probate application to HMCTS with the original will", "assistant"]],
    5: [["Receive grant; order sealed copies", "assistant"], ["Diary the 6-month Inheritance Act claim period", "assistant"]],
    6: [["Send grant to asset holders and close accounts", "assistant"], ["Sell or transfer the property and investments", "fee_earner"], ["Place section 27 Trustee Act notices (Gazette and local paper)", "assistant"], ["Pay debts, funeral account and expenses", "fee_earner"], ["Deal with income tax / CGT for the administration period", "fee_earner"]],
    7: [["Prepare estate accounts and send to executors for approval", "fee_earner"], ["Pay legacies and obtain receipts", "fee_earner"], ["Distribute residue to residuary beneficiaries", "fee_earner"], ["Obtain IHT clearance (IHT30) where IHT was payable", "fee_earner"]],
    8: [["Send final bill and close the file", "secretary"]],
  },
  Trust: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"]],
    1: [["Verify settlor and trustees' identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Advise on type of trust and tax (IHT relevant property, CGT, income tax)", "fee_earner"]],
    3: [["Draft trust deed and letter of wishes", "fee_earner"], ["Send drafts for approval", "secretary"]],
    4: [["Execute the deed", "fee_earner"], ["Transfer assets to the trustees; open trust bank account", "fee_earner"]],
    5: [["Register the trust on HMRC's Trust Registration Service (within 90 days)", "assistant"]],
    6: [["Diary annual TRS update, tax return and 10-year anniversary charge", "assistant"], ["Prepare trust accounts", "fee_earner"]],
    7: [["Send final bill and close the file", "secretary"]],
  },
});

// Family — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  Divorce: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Check for domestic abuse / safety concerns; confidential address (C8) if needed", "fee_earner"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Obtain the original or certified marriage certificate (translated if needed)", "assistant"], ["Confirm jurisdiction and that the marriage has lasted over a year", "fee_earner"], ["Agree sole or joint application; prepare the application", "fee_earner"]],
    3: [["Issue the application online and pay the court fee (or help with fees)", "assistant"], ["Diary 20 weeks from issue for the conditional order", "assistant"]],
    4: [["Check service on the respondent; diary 14 days for acknowledgment", "assistant"], ["If no acknowledgment: consider deemed service, bailiff or alternative service", "fee_earner"]],
    5: [["Advise on finances and pensions; start financial disclosure", "fee_earner"], ["Advise on arrangements for the children", "fee_earner"]],
    6: [["Apply for the conditional order with the statement in support", "fee_earner"], ["Note the date of pronouncement; diary 6 weeks and 1 day", "assistant"]],
    7: [["Check finances / pensions are settled (or advised on) before the final order", "fee_earner"], ["Apply for the final order", "fee_earner"], ["Send final order to client; advise on updating will and nominations", "secretary"]],
    8: [["Send final bill and close the file", "secretary"]],
  },
  "Financial settlement": {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Explain costs and the court's approach (s.25 factors); consider legal aid / LSPO", "fee_earner"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Gather documents: bank statements, payslips, P60s, pensions (CETVs), mortgage", "assistant"], ["Request CETVs from every pension provider", "assistant"], ["Arrange valuation of the family home", "assistant"], ["Consider mediation / arbitration / collaborative route", "fee_earner"]],
    3: [["Attend MIAM or record the exemption", "fee_earner"], ["Issue Form A (if proceedings are needed)", "fee_earner"]],
    4: [["Prepare client's Form E with documents", "fee_earner"], ["Exchange Forms E by the court's date", "fee_earner"], ["Prepare questionnaire, chronology and statement of issues", "fee_earner"], ["Build the asset schedule from both Forms E", "assistant"]],
    5: [["Attend the first appointment; note directions", "fee_earner"], ["Instruct valuers / pension on divorce expert (PODE) if directed", "fee_earner"]],
    6: [["Prepare FDR bundle and position statement; make open / without prejudice proposals", "fee_earner"], ["Attend FDR", "fee_earner"]],
    7: [["Draft the consent order and D81 statement of information", "fee_earner"], ["Lodge the consent order (or prepare for the final hearing)", "fee_earner"]],
    8: [["Serve the pension sharing annex on the provider", "assistant"], ["Transfer property (TR1) / pay lump sums as ordered", "fee_earner"], ["Advise client on updating will and nominations", "fee_earner"]],
    9: [["Send final bill and close the file", "secretary"]],
  },
  Children: {
    0: [["Send client care letter, terms of business and costs estimate", "secretary"], ["Check for safeguarding / domestic abuse concerns; confidential address (C8)", "fee_earner"]],
    1: [["Verify client identity (photo ID and proof of address)", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Advise on the welfare checklist and the court's approach", "fee_earner"], ["Attend MIAM or record the exemption", "fee_earner"], ["Try to agree arrangements (letter / mediation / parenting plan)", "fee_earner"]],
    3: [["Prepare and issue the C100 (and C1A if there are harm allegations)", "fee_earner"], ["Diary the FHDRA and Cafcass safeguarding letter", "assistant"]],
    4: [["Receive and review the Cafcass safeguarding letter", "fee_earner"], ["Attend the FHDRA; note directions", "fee_earner"]],
    5: [["Prepare statements as directed", "fee_earner"], ["Diary the section 7 report; review it when received", "assistant"], ["Consider a fact-finding hearing if harm is disputed", "fee_earner"]],
    6: [["Prepare position statement and attend the DRA", "fee_earner"]],
    7: [["Prepare the bundle for the final hearing", "assistant"], ["Send the sealed order to the client and explain it", "fee_earner"]],
    8: [["Send final bill and close the file", "secretary"]],
  },
  "Injunction / domestic abuse": {
    0: [["Take urgent instructions and complete a risk assessment (DASH)", "fee_earner"], ["Signpost to an IDVA / refuge and the police", "fee_earner"], ["Keep the client's address confidential (C8)", "fee_earner"]],
    1: [["Verify client identity", "assistant"], ["Apply for legal aid (emergency certificate if urgent)", "fee_earner"]],
    2: [["Draft the witness statement and FL401", "fee_earner"], ["Draft the proposed order", "fee_earner"]],
    3: [["Issue and attend the without-notice / on-notice hearing", "fee_earner"]],
    4: [["Arrange personal service of the order and papers on the respondent", "assistant"], ["Send a copy of the order to the police", "assistant"], ["Diary the order's expiry date", "assistant"]],
    5: [["Prepare for and attend the return hearing", "fee_earner"]],
    6: [["Send the final order to the client and police; explain breach reporting", "fee_earner"], ["Diary a review before the order expires", "assistant"]],
    7: [["Send final bill (or legal aid claim) and close the file", "secretary"]],
  },
});

// Employment — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  "Tribunal claim — for employee": {
    0: [["Send client care letter, terms and costs estimate (consider insurance / union funding)", "secretary"], ["Diary the tribunal time limit and the ACAS deadline", "assistant"]],
    1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Get the contract, policies, payslips, dismissal and grievance letters", "assistant"], ["Identify each claim and its time limit; advise on merits and remedy", "fee_earner"], ["Prepare a first schedule of loss", "fee_earner"], ["Advise the client to look for work and keep a record (mitigation)", "fee_earner"]],
    3: [["Start ACAS early conciliation (Day A) before the primary time limit", "fee_earner"], ["Record the ACAS certificate (Day B) and recalculate the time limit", "assistant"]],
    4: [["Draft and present the ET1 with the ACAS certificate number", "fee_earner"], ["Diary the ET3 response date", "assistant"]],
    5: [["Review the ET3 and advise on prospects", "fee_earner"], ["Prepare the agenda for the preliminary hearing; note directions", "fee_earner"]],
    6: [["Disclose documents and review the employer's", "fee_earner"], ["Serve an updated schedule of loss with mitigation evidence", "fee_earner"]],
    7: [["Draft and exchange witness statements", "fee_earner"], ["Agree the hearing bundle", "assistant"], ["Consider instructing counsel", "fee_earner"]],
    8: [["Prepare for the hearing or settle (COT3 / settlement agreement)", "fee_earner"]],
    9: [["Report the judgment / remedy to the client; consider appeal (42 days) or reconsideration (14 days)", "fee_earner"], ["Chase payment of the award", "assistant"]],
    10: [["Send final bill and close the file", "secretary"]],
  },
  "Tribunal claim — for employer": {
    0: [["Send client care letter, terms and costs estimate (check employment practices insurance)", "secretary"], ["Diary the ET3 deadline (28 days from the claim being sent)", "assistant"]],
    1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
    2: [["Get the personnel file, policies, investigation and dismissal documents", "assistant"], ["Identify witnesses and take initial statements", "fee_earner"], ["Advise on prospects and settlement value", "fee_earner"]],
    3: [["Speak to ACAS about conciliation", "fee_earner"]],
    4: [["Draft and file the ET3 response and grounds of resistance", "fee_earner"]],
    5: [["Prepare for the preliminary hearing; consider strike-out or a deposit order", "fee_earner"]],
    6: [["Collate and disclose documents", "assistant"]],
    7: [["Draft and exchange witness statements", "fee_earner"], ["Prepare the hearing bundle", "assistant"]],
    8: [["Prepare for the hearing or settle (COT3 / settlement agreement)", "fee_earner"]],
    9: [["Report the outcome; consider a costs application or appeal", "fee_earner"]],
    10: [["Send final bill and close the file", "secretary"]],
  },
  "Settlement agreement": {
    0: [["Confirm the employer's contribution to fees and who we invoice", "secretary"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Check payments, tax treatment (£30,000 exemption, PENP), restrictive covenants, reference and confidentiality", "fee_earner"]],
    3: [["Advise the client on the terms and the claims being given up", "fee_earner"]],
    4: [["Negotiate improvements if instructed", "fee_earner"]],
    5: [["Client signs; complete and sign the adviser's certificate", "fee_earner"], ["Return the signed agreement to the employer", "secretary"]],
    6: [["Confirm the settlement payment has been received", "assistant"]],
    7: [["Invoice the employer for the agreed contribution and close the file", "secretary"]],
  },
});

// Litigation — the same checklist for each kind of dispute (the department's stages), and debt recovery.
const LITIGATION_TASKS = {
  0: [["Send client care letter, terms and costs estimate (consider ATE / funding)", "secretary"], ["Diary the limitation date", "assistant"], ["Tell the client to keep all documents (disclosure duty)", "fee_earner"]],
  1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
  2: [["Review documents and advise on merits, value and costs risk", "fee_earner"], ["Send the letter before claim under the right pre-action protocol", "fee_earner"], ["Consider ADR / mediation and make a settlement offer (Part 36?)", "fee_earner"]],
  3: [["Draft particulars of claim and statement of truth", "fee_earner"], ["Issue the claim and pay the court fee", "assistant"], ["Serve the claim form within 4 months; diary deemed service", "assistant"]],
  4: [["Diary acknowledgment and defence dates; consider default judgment", "assistant"], ["Review the defence; consider reply / Part 18 / summary judgment", "fee_earner"], ["Complete the directions questionnaire and costs budget", "fee_earner"]],
  5: [["Disclosure: search, list (N265) and inspection", "fee_earner"], ["Review the other side's disclosure", "fee_earner"]],
  6: [["Take and serve witness statements", "fee_earner"], ["Instruct experts / serve reports and questions", "fee_earner"]],
  7: [["Pre-trial checklist; bundle; brief counsel", "fee_earner"], ["Consider settlement / Part 36 position before trial", "fee_earner"]],
  8: [["Draw up the order; assess or agree costs", "fee_earner"], ["Enforce the judgment if unpaid", "fee_earner"]],
  9: [["Send final bill and close the file", "secretary"]],
};
Object.assign(STANDARD_TASKS, {
  "Contract / debt dispute": LITIGATION_TASKS,
  "Property dispute": LITIGATION_TASKS,
  "Professional negligence": { ...LITIGATION_TASKS, 2: [["Send the letter of claim under the Professional Negligence Pre-Action Protocol", "fee_earner"], ["Diary 21 days for acknowledgment and 3 months for the response", "assistant"], ["Consider expert evidence on breach of duty", "fee_earner"]] },
  "Other dispute": LITIGATION_TASKS,
  "Debt recovery": {
    0: [["Get the contract / terms, invoices and statement of account", "assistant"], ["Check the debtor's details (Companies House / insolvency register)", "assistant"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Send the letter before claim (with the Debt PAP pack for individuals / sole traders)", "fee_earner"], ["Diary the response date (30 days under the Debt PAP)", "assistant"]],
    3: [["Issue the claim with interest and fixed costs", "assistant"]],
    4: [["Request default judgment if no response in time", "assistant"], ["Consider an admission / instalment offer, or a defence", "fee_earner"]],
    5: [["Send the judgment to the debtor; diary payment", "assistant"]],
    6: [["Order to obtain information if assets unclear", "fee_earner"], ["Choose enforcement: writ / warrant of control, attachment of earnings, charging order, third party debt order", "fee_earner"]],
    7: [["Account to the client and close the file", "secretary"]],
  },
});

// Personal injury — the department's stages; clinical negligence has its own.
const PI_TASKS = {
  0: [["Send client care letter, CFA and ATE information", "secretary"], ["Diary the limitation date", "assistant"], ["Check for before-the-event insurance", "assistant"]],
  1: [["Verify client identity", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
  2: [["Submit the claim notification (OIC / portal CNF) or send the letter of claim", "fee_earner"], ["Get photos, witness details, accident report / police report", "assistant"]],
  3: [["Chase the liability decision; diary the protocol deadline", "assistant"], ["If liability is denied, review evidence and advise", "fee_earner"]],
  4: [["Instruct the medical expert (MedCo for RTA soft tissue)", "assistant"], ["Review the medical report; agree factual corrections", "fee_earner"], ["Request the CRU certificate", "assistant"]],
  5: [["Prepare the schedule of special damages with evidence", "fee_earner"], ["Value general damages (JC Guidelines / tariff) and advise the client", "fee_earner"], ["Make or respond to offers (Part 36)", "fee_earner"]],
  6: [["Draft and issue proceedings (Stage 3 / Part 7)", "fee_earner"]],
  7: [["Settle and get the client's signed authority; court approval if a child", "fee_earner"], ["Account to the client for damages less agreed deductions", "fee_earner"]],
  8: [["Recover costs; send final bill and close the file", "secretary"]],
};
Object.assign(STANDARD_TASKS, {
  "Road traffic accident": PI_TASKS,
  "Accident at work": PI_TASKS,
  "Public liability": PI_TASKS,
  "Other injury": PI_TASKS,
  "Clinical negligence": {
    0: [["Send client care letter, CFA and ATE information", "secretary"], ["Diary the limitation date (date of knowledge?)", "fee_earner"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Request all medical records (GP and hospitals)", "assistant"], ["Paginate and screen the records; prepare a chronology", "fee_earner"]],
    3: [["Instruct experts on breach of duty and causation", "fee_earner"], ["Conference with experts / counsel on merits", "fee_earner"]],
    4: [["Send the letter of claim under the clinical negligence protocol", "fee_earner"], ["Notify NHS Resolution / the indemnifier", "assistant"]],
    5: [["Diary 4 months for the letter of response; chase", "assistant"], ["Review the response and advise", "fee_earner"]],
    6: [["Quantum evidence and schedule of loss; offers", "fee_earner"], ["Issue proceedings if not settled", "fee_earner"]],
    7: [["Settle (court approval if a child / protected party); account to the client", "fee_earner"]],
    8: [["Recover costs; send final bill and close the file", "secretary"]],
  },
});

// Corporate & commercial — by type, keyed by the type's own stage index.
const SHARE_DEAL_TASKS = {
  0: [["Send client care letter, terms and costs estimate", "secretary"], ["Conflict check on buyer, seller and target", "assistant"]],
  1: [["Verify client identity and beneficial owners", "assistant"], ["Complete AML risk assessment", "fee_earner"]],
  2: [["Review / draft heads of terms", "fee_earner"], ["Put an NDA and exclusivity agreement in place", "fee_earner"], ["Check whether NSI Act notification is mandatory", "fee_earner"]],
  3: [["Send the due diligence questionnaire", "fee_earner"], ["Review the data room; log issues (red / amber / green)", "fee_earner"], ["Prepare the due diligence report", "fee_earner"]],
  4: [["Draft / review the SPA, disclosure letter and tax covenant", "fee_earner"], ["Prepare board minutes, stock transfer forms and resignations", "assistant"]],
  5: [["Negotiate the SPA; agree warranties, limitations and price mechanism", "fee_earner"], ["Satisfy conditions; obtain consents and clearances", "fee_earner"], ["Agree the completion agenda / checklist", "fee_earner"]],
  6: [["Hold the completion meeting / virtual signing", "fee_earner"], ["Transfer consideration; release signed documents", "fee_earner"]],
  7: [["Stamp the stock transfer form (30 days)", "assistant"], ["File Companies House changes (officers, PSC) within 14 days", "assistant"], ["Update the statutory registers; issue share certificates", "assistant"], ["Diary warranty and tax covenant claim deadlines", "assistant"]],
  8: [["Send completion bible and final bill; close the file", "secretary"]],
};
Object.assign(STANDARD_TASKS, {
  "Share sale": SHARE_DEAL_TASKS,
  "Share purchase": SHARE_DEAL_TASKS,
  "Company formation": {
    0: [["Send client care letter and terms", "secretary"]],
    1: [["Verify directors, shareholders and PSCs", "assistant"]],
    2: [["Check the name is available; agree share structure and officers", "fee_earner"], ["Decide model or bespoke articles", "fee_earner"]],
    3: [["Prepare the IN01 / online incorporation and articles", "assistant"]],
    4: [["File the incorporation; send the certificate to the client", "assistant"]],
    5: [["Write up the statutory registers and PSC register", "assistant"], ["Issue share certificates", "assistant"], ["Advise on corporation tax, VAT and PAYE registration", "fee_earner"]],
    6: [["Send final bill and close the file", "secretary"]],
  },
  "Commercial contract": {
    0: [["Send client care letter and terms", "secretary"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Understand the commercial deal, risks and must-haves", "fee_earner"]],
    3: [["Draft the contract, or review the other side's draft", "fee_earner"], ["Check liability caps, indemnities, IP, data protection and termination", "fee_earner"]],
    4: [["Send mark-ups and agree points with the other side", "fee_earner"]],
    5: [["Arrange signing; send the signed copy", "secretary"], ["Diary renewal and notice dates", "assistant"]],
    6: [["Send final bill and close the file", "secretary"]],
  },
  "Shareholders' agreement": {
    0: [["Send client care letter and terms", "secretary"]],
    1: [["Verify client identity", "assistant"]],
    2: [["Take instructions on reserved matters, transfers, leavers, deadlock and dividends", "fee_earner"]],
    3: [["Draft the agreement and any new articles", "fee_earner"]],
    4: [["Agree comments from all shareholders", "fee_earner"]],
    5: [["Arrange signing; pass the special resolution and file the articles", "assistant"]],
    6: [["Send final bill and close the file", "secretary"]],
  },
});

// Crime — by type, keyed by the type's own stage index.
Object.assign(STANDARD_TASKS, {
  "Police station": {
    0: [["Log the call (DSCC reference) and arrange attendance within 45 minutes where possible", "fee_earner"]],
    1: [["Conflict check on co-suspects", "assistant"]],
    2: [["Review the custody record; note the relevant time and reviews", "fee_earner"], ["Obtain disclosure from the officer; private consultation", "fee_earner"], ["Check fitness for interview and need for an appropriate adult / interpreter", "fee_earner"]],
    3: [["Advise on interview (answer / prepared statement / no comment); attend", "fee_earner"], ["Record the advice and reasons on file", "fee_earner"]],
    4: [["Note the outcome; make representations on bail / charge", "fee_earner"], ["Diary any bail return date; open a court file if charged", "assistant"]],
    5: [["Submit the police station claim and close the file", "secretary"]],
  },
  "Magistrates' court": {
    0: [["Take instructions; check custody / bail position", "fee_earner"]],
    1: [["Verify identity; conflict check", "assistant"]],
    2: [["Apply for a representation order (interests of justice and means)", "assistant"]],
    3: [["Review the IDPC; advise on plea and credit", "fee_earner"], ["Represent at the first hearing; make bail application if needed", "fee_earner"], ["Complete the preparation for effective trial form", "fee_earner"]],
    4: [["Review initial disclosure; consider a defence statement and section 8 application", "fee_earner"]],
    5: [["Warn defence witnesses; obtain evidence and character references", "assistant"], ["Prepare cross-examination and submissions", "fee_earner"]],
    6: [["Attend trial / sentence; mitigation and pre-sentence report", "fee_earner"], ["Advise on appeal (15 business days)", "fee_earner"]],
    7: [["Submit the legal aid claim and close the file", "secretary"]],
  },
  "Crown Court": {
    0: [["Take instructions; check custody / bail position", "fee_earner"]],
    1: [["Verify identity; conflict check", "assistant"]],
    2: [["Representation order (and any contribution order)", "assistant"]],
    3: [["Note the sending date; diary the PTPH and custody time limit", "assistant"]],
    4: [["Prepare for the PTPH: plea, issues, witness requirements; brief counsel", "fee_earner"]],
    5: [["Review the served case and initial disclosure", "fee_earner"], ["Serve the defence statement within 28 days; defence witness notice", "fee_earner"], ["Consider a section 8 disclosure application", "fee_earner"]],
    6: [["Instruct experts; take defence witness statements; prepare bundles", "fee_earner"], ["Conference with counsel and the client", "fee_earner"]],
    7: [["Attend trial / sentence; mitigation and character references", "fee_earner"]],
    8: [["Advise on appeal within 28 days (and in writing)", "fee_earner"]],
    9: [["Submit the litigator's fee claim and close the file", "secretary"]],
  },
  Appeal: {
    0: [["Check the time limit for appeal immediately", "fee_earner"]],
    1: [["Verify identity; conflict check", "assistant"]],
    2: [["Obtain transcripts / papers; advise on merits", "fee_earner"]],
    3: [["Lodge the notice and grounds of appeal", "fee_earner"]],
    4: [["Prepare for the leave / appeal hearing", "fee_earner"]],
    5: [["Report the outcome to the client", "fee_earner"]],
    6: [["Submit the claim and close the file", "secretary"]],
  },
});

module.exports = { STANDARD_TASKS };
