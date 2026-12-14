"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, Compass, FileUp, FolderKanban, LibraryBig, NotebookPen, Search, ShieldCheck, Users } from "lucide-react";
import { LabviumBrand } from "../components/LabviumBrand";
import { getWorkspaceMode } from "../lib/api/client";
import { useI18n } from "../lib/i18n/LocaleProvider";

// The home page explains the product by showing it: four steps in the order
// people actually work, each with a small static sketch of the real screen.
const steps = [
  { key: "find", ko: "찾기", en: "Find", title: "제목이나 저자로 논문을 찾습니다", english: "Search papers by title or author", detail: "인용 수와 출판일로 정렬해 비교하고, 필요한 논문을 보관함에 저장합니다.", englishDetail: "Sort by citations or date, then save what you need to the library.", action: "논문 찾기", englishAction: "Find papers", href: "/discover" },
  { key: "keep", ko: "모으기", en: "Collect", title: "보관함에 모아 읽기 상태를 관리합니다", english: "Keep papers and reading status in one table", detail: "읽기 전·읽는 중·읽기 완료와 태그로 정리합니다. 가진 PDF는 직접 추가합니다.", englishDetail: "Track unread, reading and done with tags. Add PDFs you already have.", action: "논문 보관함", englishAction: "Open library", href: "/library" },
  { key: "read", ko: "읽기", en: "Read", title: "PDF에 하이라이트와 메모를 남깁니다", english: "Highlight and annotate the PDF", detail: "메모는 원문 위치에 연결되어, 나중에 그 문장으로 바로 돌아갈 수 있습니다.", englishDetail: "Each memo stays linked to its passage, so you can return to the exact sentence.", action: "연구 노트", englishAction: "Research notes", href: "/workspace" },
  { key: "organize", ko: "묶기", en: "Organize", title: "연구 질문별 프로젝트로 묶습니다", english: "Group work by research question", detail: "논문, 조건 비교, 결정 이유, 인수인계 기록이 한 프로젝트에 모입니다.", englishDetail: "Papers, comparisons, decisions and handoff notes live in one project.", action: "연구 프로젝트", englishAction: "Open projects", href: "/projects" },
] as const;

const areas = [
  { icon: LibraryBig, ko: "읽고 정리하기", en: "Read and organize", items: [
    { ko: "논문 보관함", en: "Library", detail: "저장한 논문과 읽기 상태, 태그를 한 표에서 봅니다.", english: "Saved papers, reading status and tags in one table.", href: "/library" },
    { ko: "연구 노트", en: "Research notes", detail: "원문 근거와 내 생각을 묶어 기록합니다.", english: "Notes that keep evidence and your reasoning together.", href: "/workspace" },
    { ko: "태그", en: "Tags", detail: "주제어를 정리하고 겹치는 태그를 합칩니다.", english: "Tidy topics and merge overlapping tags.", href: "/tags" },
  ] },
  { icon: Compass, ko: "찾기", en: "Find", items: [
    { ko: "논문 찾기", en: "Discover", detail: "학술 출처에서 제목·저자·DOI로 검색합니다.", english: "Search scholarly sources by title, author or DOI.", href: "/discover" },
    { ko: "연구 자료 검색", en: "Search my research", detail: "보관한 논문, 노트, 메모를 한 번에 찾습니다.", english: "Search your saved papers, notes and memos at once.", href: "/search" },
    { ko: "연구 도우미", en: "Research assistant", detail: "질문에 쓸 원문 근거를 골라 내보냅니다.", english: "Pick source passages for a question and export them.", href: "/assistant" },
  ] },
  { icon: FolderKanban, ko: "프로젝트로 묶기", en: "Projects", items: [
    { ko: "연구 프로젝트", en: "Projects", detail: "질문별로 논문과 노트, 판단을 모읍니다.", english: "Papers, notes and decisions under one question.", href: "/projects" },
    { ko: "연관 지도와 조건 비교", en: "Map and comparisons", detail: "논문 사이의 연결을 보고, 실험 조건과 한계를 나란히 비교합니다.", english: "See how papers connect and compare conditions side by side.", href: "/projects" },
    { ko: "인수인계와 재현 기록", en: "Handoff and reproduction", detail: "후임이 읽을 논문과 첫 작업, 데이터·코드 버전을 남깁니다.", english: "Leave the first reading, first task, and data and code versions.", href: "/projects" },
  ] },
  { icon: Users, ko: "연구실과 함께", en: "With your lab", items: [
    { ko: "공유 캘린더", en: "Shared calendar", detail: "실험, 미팅, 마감 일정을 함께 봅니다.", english: "Experiments, meetings and deadlines in one calendar.", href: "/collaboration/calendar" },
    { ko: "아이디어 검토", en: "Idea reviews", detail: "논문이나 노트를 올리고 댓글로 의견을 받습니다.", english: "Share a paper or note and collect comments.", href: "/collaboration/ideas" },
    { ko: "업무 배정", en: "Tasks", detail: "담당자와 마감일을 정하고 결과를 확인합니다.", english: "Set an owner and a deadline, then review the result.", href: "/collaboration/tasks" },
  ] },
] as const;

function StepSketch({ step, ko }: { step: (typeof steps)[number]["key"]; ko: boolean }) {
  if (step === "find") return <div className="lv-mock lv-mock--find" aria-hidden="true">
    <div className="lv-mock-search"><Search size={13} /><span>CO2 storage site screening</span></div>
    <div className="lv-mock-row"><b>Screening and ranking of saline aquifers…</b><small>{ko ? "2019 · 인용 412" : "2019 · 412 citations"}</small><i>{ko ? "저장" : "Save"}</i></div>
    <div className="lv-mock-row"><b>Capacity estimation for CO2 storage sites</b><small>{ko ? "2021 · 인용 96" : "2021 · 96 citations"}</small><i>{ko ? "저장" : "Save"}</i></div>
  </div>;
  if (step === "keep") return <div className="lv-mock lv-mock--keep" aria-hidden="true">
    <div className="lv-mock-row"><b>Screening a CO2 Storage Site</b><span className="lv-mock-status lv-mock-status--reading">{ko ? "읽는 중" : "Reading"}</span><em>ccs</em></div>
    <div className="lv-mock-row"><b>Muon Tomography: Counts to Density</b><span className="lv-mock-status">{ko ? "읽기 전" : "Unread"}</span><em>muon</em></div>
    <div className="lv-mock-row"><b>Seismic Evidence for a Subsurface Model</b><span className="lv-mock-status lv-mock-status--done">{ko ? "읽기 완료" : "Done"}</span><em>seismic</em></div>
  </div>;
  if (step === "read") return <div className="lv-mock lv-mock--read" aria-hidden="true">
    <p><span className="lv-mock-line" /><span className="lv-mock-line lv-mock-line--mark" /><span className="lv-mock-line lv-mock-line--short" /></p>
    <div className="lv-mock-memo">{ko ? "압력 조건이 우리 실험과 다름. 비교표에 추가." : "Pressure differs from our setup. Add to comparison."}</div>
  </div>;
  return <div className="lv-mock lv-mock--organize" aria-hidden="true">
    <b>{ko ? "염수층 저장 용량, 무엇이 좌우하나?" : "What controls aquifer storage capacity?"}</b>
    <ul><li>{ko ? "논문 8편" : "8 papers"}</li><li>{ko ? "조건 비교 3건" : "3 comparisons"}</li><li>{ko ? "결정 기록 2건" : "2 decisions"}</li></ul>
  </div>;
}

export function HomeView() {
  const { locale } = useI18n();
  const ko = locale === "ko", cloud = getWorkspaceMode() === "cloud";
  return <div className="lv-home lv-home--connected">
    <section className="lv-home-head" aria-labelledby="lv-home-title">
      <LabviumBrand variant="hero" />
      <h1 id="lv-home-title">{ko ? "논문을 찾고, 읽고, 정리해서 연구로 잇습니다." : "Find, read and organize papers into research."}</h1>
      <p className="lv-home-lead">{ko ? "찾은 논문을 보관함에 모으고, PDF에 메모를 남기고, 연구 질문별 프로젝트로 묶는 논문 관리 공간입니다." : "A paper manager for collecting what you find, annotating PDFs, and grouping work by research question."}</p>
      <div className="lv-home-actions">
        <Link className="reader-action" href="/discover"><Search size={16} aria-hidden="true" />{ko ? "논문 찾기" : "Find papers"}</Link>
        <Link className="reader-control" href="/library"><FileUp size={16} aria-hidden="true" />{ko ? "가진 PDF 추가" : "Add a PDF"}</Link>
        <Link className="reader-control" href={cloud ? "/projects" : "/library"}><NotebookPen size={16} aria-hidden="true" />{ko ? cloud ? "내 프로젝트 열기" : "샘플 논문으로 둘러보기" : cloud ? "Open my projects" : "Explore with sample papers"}</Link>
      </div>
    </section>

    <section className="lv-flow" aria-labelledby="lv-flow-title">
      <div className="lv-section-heading"><h2 id="lv-flow-title">{ko ? "이렇게 씁니다" : "How it works"}</h2><Link href="/guide" className="text-link">{ko ? "사용 안내 전체 보기" : "Read the full guide"}<ArrowRight size={14} aria-hidden="true" /></Link></div>
      <ol className="lv-steps">{steps.map((step, index) => <li key={step.key} className="lv-step">
        <p className="lv-step-label"><span>{index + 1}</span>{ko ? step.ko : step.en}</p>
        <StepSketch step={step.key} ko={ko} />
        <h3>{ko ? step.title : step.english}</h3>
        <p>{ko ? step.detail : step.englishDetail}</p>
        <Link className="text-link" href={step.href}>{ko ? step.action : step.englishAction}<ArrowRight size={14} aria-hidden="true" /></Link>
      </li>)}</ol>
    </section>

    <section className="lv-areas" aria-labelledby="lv-areas-title">
      <div className="lv-section-heading"><h2 id="lv-areas-title">{ko ? "기능 한눈에 보기" : "Everything in one place"}</h2></div>
      <div className="lv-area-grid">{areas.map(({ icon: Icon, ko: title, en, items }) => <div className="lv-area" key={en}>
        <h3><Icon size={17} aria-hidden="true" />{ko ? title : en}</h3>
        <ul>{items.map(item => <li key={item.en}><Link href={item.href}><strong>{ko ? item.ko : item.en}</strong><span>{ko ? item.detail : item.english}</span></Link></li>)}</ul>
      </div>)}</div>
    </section>

    <aside className="lv-home-storage-note" aria-label={ko ? "저장 위치 안내" : "Where your work is saved"}><ShieldCheck size={18} aria-hidden="true" /><p>{ko ? cloud ? "같은 계정으로 로그인하면 다른 기기에서도 저장한 내용을 볼 수 있습니다. 팀 공간의 자료는 초대된 구성원과 공유됩니다." : "지금 작업은 이 브라우저에만 저장됩니다. 저장 위치와 백업은 ‘계정과 저장’에서 확인할 수 있습니다." : cloud ? "Sign in with the same account to see your saved work on another device. Team workspaces are shared with invited members." : "Your work is saved in this browser only. Check storage and backups under Account and storage."} <Link href="/account" className="text-link">{ko ? "계정과 저장" : "Account and storage"}</Link>{" "}<Link href="/collaboration/calendar" className="text-link"><CalendarDays size={14} aria-hidden="true" />{ko ? "연구실 일정" : "Lab calendar"}</Link></p></aside>
  </div>;
}
