import Link from 'next/link';
const steps = [['Asked', 'lapis'], ['Checked', 'lapis'], ['Approved', 'pyrite'], ['Counted', 'turq'], ['Paid', 'rhodo']];
const gems: [string, string, number][] = [['lapis', 'See costs early', 210], ['rhodo', 'Catch short deliveries', 290], ['turq', 'Clients join free', 370]];
const plans: [string, string, string, string[], string, number][] = [['site', 'Site', '9,000', ['1 project', '5 staff'], 'turq', 60], ['firm', 'Firm', '24,000', ['5 projects', '20 staff'], 'lapis', 110], ['group', 'Group', '60,000', ['No project limit', 'No staff limit'], 'pyrite', 160]];
const pad = 'var(--pad)', h2 = { fontSize: 'clamp(30px,3.8vw,48px)', lineHeight: 1.05 };
export default function Landing() {
  return <>
    <div className="hero" style={{ paddingBottom: 130 }}>
      <header className="row" style={{ padding: `20px ${pad}` }}><span className="logo" style={{ marginRight: 'auto' }}>MONOLITH</span><a href="#pricing" className="btn black" style={{ borderColor: 'transparent' }}>Pricing</a><Link href="/login" className="btn white">Log in</Link></header>
      <div style={{ padding: `clamp(60px,9vw,110px) ${pad} 0` }}><h1 style={{ fontSize: 'clamp(38px,5.8vw,74px)', maxWidth: 760 }}>Pay for what arrived.</h1><p style={{ margin: '24px 0 32px', fontSize: 21 }}>Every order on your site, from request to payment.</p><div className="row"><Link href="/signup" className="btn gold">Start free trial</Link><Link href="/login" className="btn black">See demo</Link></div></div>
    </div>
    <main>
      <section className="marble jag" style={{ marginTop: -9, padding: `72px ${pad} 40px` }}><h2 className="wide" style={{ ...h2, marginBottom: 32 }}>How it works</h2><ol style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>{steps.map(([t, c]) => <li key={t} className="card"><div className={`strip ${c}`} /><div style={{ padding: '16px 18px 20px', fontSize: 22, fontWeight: 800 }}>{t}</div></li>)}</ol></section>
      <section style={{ padding: `40px ${pad} 0`, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', gap: '40px 32px', alignItems: 'end' }}>{gems.map(([c, t, h]) => <div key={t}><div className={`${c} chunk`} style={{ height: h }} /><h3 style={{ marginTop: 20, fontSize: 24, fontWeight: 800, fontStretch: '114%' }}>{t}</h3></div>)}</section>
      <section id="pricing" style={{ padding: `88px ${pad} 72px` }}><h2 className="wide" style={{ ...h2, marginBottom: 32 }}>Pricing</h2><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', gap: 24, alignItems: 'end' }}>
        {plans.map(([id, n, p, li, c, h]) => <div key={id} className="card lift"><div className={c} style={{ height: h }} /><div className="pad stack"><h3 className="wide" style={{ fontSize: 30 }}>{n}</h3><p><b style={{ fontSize: 28 }}>Rs {p}</b> a month</p><ul>{li.map((x) => <li key={x}>{x}</li>)}</ul><Link href={`/signup?plan=${id}`} className={`btn ${id === 'firm' ? '' : 'line'}`}>Start</Link></div></div>)}
      </div><p style={{ marginTop: 24 }}>14 days free. No card needed.</p></section>
    </main></>;
}
