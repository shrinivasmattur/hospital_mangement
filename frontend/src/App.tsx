import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowRight, CalendarDays, Check, ChevronDown, Clock3, HeartPulse, LayoutDashboard, LogOut, Menu, PhoneCall, Search, ShieldCheck, Stethoscope, UserRound, X } from 'lucide-react'
import NearbyHospitals from './NearbyHospitals'

const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://hospital-mangement-o53s.onrender.com/api' : 'http://localhost:8000/api')
type User = { id: number; name: string; email: string; role: string; specialty?: string; age?: number | null; phone?: string | null; address?: string | null; blood_group?: string | null }
type Doctor = User
type Appointment = { id: number; doctor: User; patient: User; starts_at: string; status: string; reason?: string }

function App() {
  const [token, setToken] = useState(localStorage.getItem('carepoint-token') || '')
  const [user, setUser] = useState<User | null>(null)
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<'discover' | 'appointments'>('discover')
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot-password' | 'reset-password'>('login')
  const [resetToken, setResetToken] = useState('')
  const googleButtonRef = useRef<HTMLDivElement>(null)
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [registrationRole, setRegistrationRole] = useState<'patient' | 'doctor'>('patient')
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10))
  const [availableSlots, setAvailableSlots] = useState<string[]>([])
  const [selectedSlot, setSelectedSlot] = useState('')
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [rescheduleAppointment, setRescheduleAppointment] = useState<Appointment | null>(null)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const tokenFromUrl = new URLSearchParams(window.location.search).get('token')
    if (tokenFromUrl) {
      setResetToken(tokenFromUrl)
      setAuthMode('reset-password')
      setAuthOpen(true)
    }
  }, [])

  useEffect(() => {
    if (!authOpen || authMode !== 'login' || !googleClientId || !googleButtonRef.current) return
    const googleWindow = window as typeof window & { google?: any }
    const renderGoogleButton = () => {
      if (!googleWindow.google || !googleButtonRef.current) return
      googleButtonRef.current.replaceChildren()
      googleWindow.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: (response: { credential: string }) => void signInWithGoogle(response.credential),
      })
      googleWindow.google.accounts.id.renderButton(googleButtonRef.current, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', width: Math.min(360, window.innerWidth - 72) })
    }
    const script = document.querySelector<HTMLScriptElement>('script[data-google-identity]') || document.createElement('script')
    if (!script.src) {
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      script.dataset.googleIdentity = 'true'
    }
    script.addEventListener('load', renderGoogleButton)
    if (!document.head.contains(script)) document.head.appendChild(script)
    renderGoogleButton()
    return () => script.removeEventListener('load', renderGoogleButton)
  }, [authOpen, authMode, googleClientId])

  async function request(path: string, init: RequestInit = {}) {
    const response = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers } })
    const data = response.status === 204 ? null : await response.json()
    if (!response.ok) throw new Error(data?.detail || 'Something went wrong. Please try again.')
    return data
  }

  async function loadDoctors(term = '') {
    try { setDoctors(await request(`/doctors${term ? `?search=${encodeURIComponent(term)}` : ''}`)) }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not load doctors.') }
  }
  async function loadAppointments() {
    try { setAppointments(await request('/appointments')) }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not load appointments.') }
  }
  useEffect(() => { void loadDoctors() }, [])
  useEffect(() => {
    if (!selectedDoctor) { setAvailableSlots([]); return }
    let active = true
    setSlotsLoading(true); setSelectedSlot(''); setAvailableSlots([])
    request(`/doctors/${selectedDoctor.id}/slots?date=${selectedDate}`)
      .then((slots: string[]) => { if (active) setAvailableSlots(slots) })
      .catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : 'Could not load available times.') })
      .finally(() => { if (active) setSlotsLoading(false) })
    return () => { active = false }
  }, [selectedDoctor?.id, selectedDate])
  useEffect(() => {
    if (!token) { setUser(null); setAppointments([]); return }
    request('/auth/me').then((account: User) => { setUser(account); if (account.role === 'patient' && (account.age == null || !account.phone || !account.address || !account.blood_group)) setProfileOpen(true) }).catch(() => { localStorage.removeItem('carepoint-token'); setToken('') })
    void loadAppointments()
  }, [token])
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 4200); return () => window.clearTimeout(timer) }, [notice])

  async function signInWithGoogle(credential: string) {
    setLoading(true)
    try {
      const response = await fetch(`${API}/auth/google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Google sign-in failed')
      localStorage.setItem('carepoint-token', data.access_token)
      setToken(data.access_token)
      setUser(data.user)
      setAuthOpen(false)
      if (data.user.role === 'patient' && (data.user.age == null || !data.user.phone || !data.user.address || !data.user.blood_group)) setProfileOpen(true)
      setNotice(`Welcome${data.user.name ? `, ${data.user.name.split(' ')[0]}` : ''}!`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Google sign-in failed.')
    } finally {
      setLoading(false)
    }
  }

  async function requestPasswordReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    const form = new FormData(event.currentTarget)
    try {
      const response = await fetch(`${API}/auth/forgot-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.get('email') }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not request a password reset.')
      setAuthOpen(false)
      setNotice(data.message)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not request a password reset.')
    } finally {
      setLoading(false)
    }
  }

  async function saveNewPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    if (password !== String(form.get('confirm_password'))) {
      setNotice('The passwords do not match.')
      return
    }
    setLoading(true)
    try {
      const response = await fetch(`${API}/auth/reset-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: resetToken, password }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not reset the password.')
      window.history.replaceState({}, '', window.location.pathname)
      setResetToken('')
      setAuthMode('login')
      setNotice(data.message)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not reset the password.')
    } finally {
      setLoading(false)
    }
  }

  async function authenticate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true)
    const form = new FormData(event.currentTarget)
    try {
      if (authMode === 'register') await request('/auth/register', { method: 'POST', body: JSON.stringify({ name: form.get('name'), email: form.get('email'), password: form.get('password'), role: registrationRole, specialty: registrationRole === 'doctor' ? form.get('specialty') : null, age: registrationRole === 'patient' ? Number(form.get('age')) : null, phone: registrationRole === 'patient' ? form.get('phone') : null, address: registrationRole === 'patient' ? form.get('address') : null, blood_group: registrationRole === 'patient' ? form.get('blood_group') : null }) })
      const body = new URLSearchParams({ username: String(form.get('email')), password: String(form.get('password')) })
      const result = await fetch(`${API}/auth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
      const data = await result.json()
      if (!result.ok) throw new Error(data.detail || 'Could not sign in')
      localStorage.setItem('carepoint-token', data.access_token); setToken(data.access_token); setUser(data.user); setAuthOpen(false); if (data.user.role === 'patient' && (data.user.age == null || !data.user.phone || !data.user.address || !data.user.blood_group)) setProfileOpen(true); setNotice(data.user.role === 'doctor' ? 'Doctor account created. Patients can now view your profile and schedule.' : `Welcome${data.user.name ? `, ${data.user.name.split(' ')[0]}` : ''}!`)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not sign in.') }
    finally { setLoading(false) }
  }

  async function book(doctor: Doctor, event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user) { setAuthOpen(true); setAuthMode('login'); setNotice('Sign in or create a patient account to send this request.'); return }
    if (user.role === 'patient' && (user.age == null || !user.phone || !user.address || !user.blood_group)) { setProfileOpen(true); setNotice('Complete your patient details before booking.'); return }
    const form = new FormData(event.currentTarget)
    try {
      await request('/appointments', { method: 'POST', body: JSON.stringify({ doctor_id: doctor.id, starts_at: String(form.get('starts_at')), reason: form.get('reason') || null }) })
      setSelectedDoctor(null); setNotice('Appointment request sent to the doctor for approval.'); setActive('appointments'); await loadAppointments()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not book this appointment.') }
  }

  async function savePatientProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const updated = await request('/auth/me/profile', { method: 'PUT', body: JSON.stringify({ age: Number(form.get('age')), phone: form.get('phone'), address: form.get('address'), blood_group: form.get('blood_group') }) })
      setUser(updated); setProfileOpen(false); setNotice('Your patient details have been saved.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save your patient details.') }
  }

  async function cancel(id: number) {
    try { await request(`/appointments/${id}/cancel`, { method: 'PATCH' }); setNotice('Appointment cancelled.'); await loadAppointments() }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not cancel appointment.') }
  }
  async function respondToRequest(id: number, action: 'accept' | 'reject') {
    try {
      await request(`/appointments/${id}/${action}`, { method: 'PATCH' })
      setNotice(action === 'accept' ? 'Appointment accepted.' : 'Appointment request declined.')
      await loadAppointments()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not update this request.') }
  }
  async function reschedule(id: number, doctorId: number, event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await request(`/appointments/${id}/reschedule`, { method: 'PATCH', body: JSON.stringify({ doctor_id: doctorId, starts_at: new Date(String(form.get('starts_at'))).toISOString(), reason: form.get('reason') || null }) })
      setRescheduleAppointment(null); setNotice('Your appointment has been rescheduled.'); await loadAppointments()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not reschedule appointment.') }
  }
  function signOut() { localStorage.removeItem('carepoint-token'); setToken(''); setUser(null); setActive('discover'); setNotice('You’ve been signed out.') }

  const upcoming = useMemo(() => appointments.filter(item => ['requested', 'accepted'].includes(item.status) && new Date(item.starts_at) >= new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at)), [appointments])
  const dateLabel = (value: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en', options).format(new Date(value))

  if (user?.role === 'doctor') return <DoctorWorkspace user={user} appointments={appointments} request={request} onRespond={respondToRequest} onSignOut={signOut} notice={notice} clearNotice={() => setNotice('')} />

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#top" onClick={() => setActive('discover')}><span className="brand-mark"><HeartPulse size={22}/></span><span>carepoint<span className="brand-dot">.</span></span></a><nav className="desktop-nav"><button className={active === 'discover' ? 'nav-link active' : 'nav-link'} onClick={() => setActive('discover')}>Find a doctor</button><button className={active === 'appointments' ? 'nav-link active' : 'nav-link'} onClick={() => user ? setActive('appointments') : (setAuthMode('login'), setAuthOpen(true))}>My appointments</button>{user?.role === 'patient' && <button className="nav-link" onClick={() => setProfileOpen(true)}>My profile</button>}</nav><a className="emergency-call" href="tel:108" aria-label="Call emergency services at 108"><PhoneCall size={15}/><span>Emergency: Call 108</span></a><div className="top-actions">{user ? <><button className="profile-pill" onClick={() => setActive('appointments')}><span className="avatar-small">{user.name.slice(0,1).toUpperCase()}</span><span>{user.name.split(' ')[0]}</span><ChevronDown size={15}/></button><button className="icon-button logout" onClick={signOut} title="Sign out"><LogOut size={17}/></button></> : <><button className="text-button" onClick={() => { setAuthMode('login'); setAuthOpen(true) }}>Log in</button><button className="primary-button small" onClick={() => { setAuthMode('register'); setAuthOpen(true) }}>Create account <ArrowRight size={15}/></button></>}</div><button className="mobile-menu" aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(open => !open)}>{mobileMenuOpen ? <X size={22}/> : <Menu size={22}/>}</button><div className={`mobile-panel ${mobileMenuOpen ? 'open' : ''}`}>
      <button onClick={() => { setActive('discover'); setMobileMenuOpen(false) }}>Find a doctor</button>
      <button onClick={() => { if (user) setActive('appointments'); else { setAuthMode('login'); setAuthOpen(true) } setMobileMenuOpen(false) }}>My appointments</button>
      {user?.role === 'patient' && <button onClick={() => { setProfileOpen(true); setMobileMenuOpen(false) }}>My profile</button>}
      {user ? <button onClick={() => { signOut(); setMobileMenuOpen(false) }}>Sign out</button> : <div className="mobile-auth-actions"><button className="text-button" onClick={() => { setAuthMode('login'); setAuthOpen(true); setMobileMenuOpen(false) }}>Log in</button><button className="primary-button" onClick={() => { setAuthMode('register'); setAuthOpen(true); setMobileMenuOpen(false) }}>Create account <ArrowRight size={15}/></button></div>}
    </div></header>

    <main id="top"><section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot"/> YOUR HEALTH, IN GOOD HANDS</div><h1>Care that fits<br/>your <span className="serif-accent">life.</span></h1><p className="hero-text">Find the right doctor and book a visit that works for you. Better care starts with one simple step.</p><div className="hero-actions"><button className="primary-button" onClick={() => document.getElementById('doctors')?.scrollIntoView({ behavior: 'smooth' })}>Find your doctor <ArrowRight size={17}/></button><span className="hero-note"><ShieldCheck size={16}/> Trusted care, made simple</span></div><div className="hero-stats"><div><strong>20<span>+</span></strong><small>specialties</small></div><i/><div><strong>50<span>+</span></strong><small>expert doctors</small></div><i/><div><strong>4.9<span className="star">★</span></strong><small>patient rating</small></div></div></div><div className="hero-art"><div className="hero-wash"/><div className="sun-orb"/><div className="leaf leaf-one"/><div className="leaf leaf-two"/><div className="leaf leaf-three"/><div className="doctor-illustration"><div className="doctor-hair"/><div className="doctor-face"><div className="eye eye-left"/><div className="eye eye-right"/><div className="smile"/></div><div className="neck"/><div className="coat"><div className="shirt"/><div className="coat-left"/><div className="coat-right"/><div className="stethoscope"><span/></div><div className="coat-pocket"/></div><div className="doctor-arm"/><div className="plant-pot"/><div className="art-card"><span className="art-icon"><CalendarDays size={17}/></span><span><b>Appointments</b><small>On your schedule</small></span><Check size={17} className="art-check"/></div></div><div className="art-caption"><span className="caption-pulse"><Activity size={14}/></span><span>Here for your health</span></div></div></section>

    <section className="trust-strip"><div><span className="trust-icon"><ShieldCheck size={20}/></span><span><b>Care you can trust</b><small>Verified professionals</small></span></div><div><span className="trust-icon"><Clock3 size={20}/></span><span><b>Easy scheduling</b><small>Book in just a few clicks</small></span></div><div><span className="trust-icon"><HeartPulse size={20}/></span><span><b>Here for you</b><small>Every step of the way</small></span></div></section>

    <NearbyHospitals/><section className="doctors-section" id="doctors"><div className="section-heading"><div><div className="eyebrow section-eyebrow">MEET YOUR CARE TEAM</div><h2>Find a doctor who <span className="serif-accent">gets you.</span></h2><p>Thoughtful care starts with the right connection.</p></div><span className="doctor-count"><span className="count-dot"/>{doctors.length} {doctors.length === 1 ? 'doctor' : 'doctors'} available</span></div><form className="searchbar" onSubmit={event => { event.preventDefault(); setQuery(search); void loadDoctors(search) }}><Search size={19}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by doctor name or specialty..."/><button className="search-submit" type="submit">Search doctors</button></form>
    <div className="results-bar"><span>{query ? <>Results for <b>“{query}”</b></> : 'Our specialists'}</span><span className="sort-label"><span className="online-dot"/> Accepting new patients</span></div>
    {doctors.length ? <div className="doctor-grid">{doctors.map((doctor, i) => <article className="doctor-card" key={doctor.id}><div className={`doctor-avatar tone-${i % 4}`}><Stethoscope size={28}/><span className="avatar-online"/></div><div className="doctor-info"><div className="doctor-heading"><div><h3>{doctor.name}</h3><p>Department: {doctor.specialty || 'General Medicine'}</p></div><span className="rating">★ <b>4.9</b></span></div><div className="doctor-meta"><span><CalendarDays size={15}/> 30-minute appointment slots</span><span><ShieldCheck size={15}/> Doctor profile</span></div><div className="doctor-card-bottom"><span className="availability-label"><span className="online-dot"/> Check open appointment times</span><button className="book-button" onClick={() => { setSelectedDate(new Date().toISOString().slice(0, 10)); setSelectedDoctor(doctor) }}>See availability <ArrowRight size={15}/></button></div></div></article>)}</div> : <div className="empty-doctors"><span className="empty-icon"><UserRound size={23}/></span><h3>{query ? 'No doctors found' : 'No doctor profiles yet'}</h3><p>{query ? 'Try another name or specialty.' : 'Doctor profiles appear here after doctors sign up.'}</p>{query && <button className="text-button" onClick={() => { setSearch(''); setQuery(''); void loadDoctors() }}>Clear search</button>}</div>}
    </section>

    <section className="bottom-cta"><div className="cta-mark"><HeartPulse size={23}/></div><div><h2>A healthier you starts here.</h2><p>Make time for your health. Find the right care today.</p></div><button onClick={() => document.getElementById('doctors')?.scrollIntoView({ behavior: 'smooth' })}>Explore doctors <ArrowRight size={16}/></button><div className="cta-decoration"/></section></main>
    <footer><a className="brand footer-brand" href="#top"><span className="brand-mark"><HeartPulse size={20}/></span><span>carepoint<span className="brand-dot">.</span></span></a><span>Care for every part of you.</span><span>© 2025 CarePoint Health</span></footer>

    {active === 'appointments' && user && <div className="overlay" onClick={() => setActive('discover')}><section className="appointments-panel" onClick={event => event.stopPropagation()}><div className="panel-header"><div><div className="eyebrow">YOUR CARE, ALL IN ONE PLACE</div><h2>My appointments</h2></div><button className="icon-button" onClick={() => setActive('discover')}><X size={19}/></button></div><div className="panel-tabs"><span className="selected-tab">Upcoming <b>{upcoming.length}</b></span><span className="muted-tab">All visits</span></div>{appointments.length ? <div className="appointment-list">{appointments.map(item => <article className={`appointment-card ${item.status === 'cancelled' ? 'cancelled' : ''}`} key={item.id}><div className="appointment-date"><b>{dateLabel(item.starts_at, { day: '2-digit' })}</b><span>{dateLabel(item.starts_at, { month: 'short' })}</span></div><div className="appointment-details"><span className="appointment-state"><i/> {item.status === 'requested' ? 'AWAITING DOCTOR' : item.status === 'accepted' ? 'CONFIRMED' : item.status === 'rejected' ? 'DECLINED' : 'CANCELLED'}</span><h3>{user.role === 'doctor' ? item.patient.name : item.doctor.name}</h3><p>{user.role === 'doctor' ? 'Patient visit' : item.doctor.specialty || 'Consultation'} · {dateLabel(item.starts_at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}</p>{item.reason && <small>“{item.reason}”</small>}</div>{item.status === 'requested' && user.role === 'doctor' ? <div className="appointment-actions"><button className="accept-link" onClick={() => void respondToRequest(item.id, 'accept')}>Accept</button><button className="cancel-link" onClick={() => void respondToRequest(item.id, 'reject')}>Decline</button></div> : ['requested', 'accepted'].includes(item.status) && <div className="appointment-actions"><button className="cancel-link" onClick={() => setRescheduleAppointment(item)}>Change time</button><button className="cancel-link" onClick={() => void cancel(item.id)}>Cancel</button></div>}</article>)}</div> : <div className="empty-panel"><span className="empty-icon"><CalendarDays size={24}/></span><h3>No appointments yet</h3><p>Your requests and confirmed visits will appear here.</p><button className="primary-button" onClick={() => setActive('discover')}>Find a doctor <ArrowRight size={16}/></button></div>}</section></div>}

    {selectedDoctor && <div className="overlay" onClick={() => setSelectedDoctor(null)}><section className="booking-modal" onClick={event => event.stopPropagation()}><div className="panel-header"><div><div className="eyebrow">BOOK AN APPOINTMENT</div><h2>With {selectedDoctor.name}</h2><p className="modal-subtitle">Department: {selectedDoctor.specialty || 'General Medicine'}</p></div><button className="icon-button" onClick={() => setSelectedDoctor(null)}><X size={19}/></button></div><form className="booking-form" onSubmit={event => void book(selectedDoctor, event)}><label>Choose a date<input type="date" value={selectedDate} min={new Date().toISOString().slice(0, 10)} onChange={event => setSelectedDate(event.target.value)} required/><small>Available appointment times are shown in UTC.</small></label><div className="slot-picker">{slotsLoading ? <p>Checking availability...</p> : availableSlots.length ? availableSlots.map(slot => <button type="button" key={slot} className={selectedSlot === slot ? "time-slot selected" : "time-slot"} onClick={() => setSelectedSlot(slot)}>{slot.slice(11, 16)} UTC</button>) : <p>No available times on this date. Try another day.</p>}</div><input type="hidden" name="starts_at" value={selectedSlot}/><label>What would you like help with? <span className="optional">Optional</span><textarea name="reason" maxLength={500} placeholder="Share anything that might help your doctor prepare..." rows={3}/></label><button className="primary-button full-button" disabled={!selectedSlot || slotsLoading}>Send appointment request <ArrowRight size={16}/></button></form></section></div>}

    {rescheduleAppointment && <div className="overlay" onClick={() => setRescheduleAppointment(null)}><section className="booking-modal" onClick={event => event.stopPropagation()}><div className="panel-header"><div><div className="eyebrow">CHANGE YOUR APPOINTMENT</div><h2>With {rescheduleAppointment.doctor.name}</h2><p className="modal-subtitle">{rescheduleAppointment.doctor.specialty || 'General Medicine'}</p></div><button className="icon-button" onClick={() => setRescheduleAppointment(null)}><X size={19}/></button></div><form className="booking-form" onSubmit={event => void reschedule(rescheduleAppointment.id, rescheduleAppointment.doctor.id, event)}><label>Choose a new date and time<input type="datetime-local" name="starts_at" required min={new Date(Date.now() + 3600000).toISOString().slice(0,16)}/></label><label>What would you like help with? <span className="optional">Optional</span><textarea name="reason" maxLength={500} defaultValue={rescheduleAppointment.reason || ''} rows={3}/></label><button className="primary-button full-button">Save new time <ArrowRight size={16}/></button></form></section></div>}

    {profileOpen && user?.role === "patient" && <div className="overlay" onClick={() => setProfileOpen(false)}><section className="auth-modal profile-modal" onClick={event => event.stopPropagation()}><button className="icon-button auth-close" onClick={() => setProfileOpen(false)}><X size={19}/></button><div className="auth-logo"><span className="brand-mark"><UserRound size={21}/></span></div><div className="eyebrow">PATIENT PROFILE</div><h2>Your details</h2><p className="auth-description">Add your age, phone number, address, and blood group for appointment requests.</p><form className="auth-form" onSubmit={savePatientProfile}><label>Age<input name="age" type="number" min="0" max="120" required defaultValue={user.age ?? ""}/></label><label>Phone number<input name="phone" type="tel" minLength={7} maxLength={32} required defaultValue={user.phone ?? ""} autoComplete="tel"/></label><label>Address<textarea name="address" minLength={5} maxLength={500} required defaultValue={user.address ?? ""} autoComplete="street-address" rows={2}/></label><label>Blood group<select name="blood_group" required defaultValue={user.blood_group ?? ""}><option value="" disabled>Select blood group</option><option>A+</option><option>A-</option><option>B+</option><option>B-</option><option>AB+</option><option>AB-</option><option>O+</option><option>O-</option></select></label><button className="primary-button full-button">Save details <ArrowRight size={16}/></button></form></section></div>}    {authOpen && <div className="overlay" onClick={() => setAuthOpen(false)}><section className="auth-modal" onClick={event => event.stopPropagation()}><button className="icon-button auth-close" onClick={() => setAuthOpen(false)}><X size={19}/></button><div className="auth-logo"><span className="brand-mark"><HeartPulse size={22}/></span></div><div className="eyebrow">WELCOME TO CAREPOINT</div><h2>{authMode === 'login' ? 'Good to see you.' : authMode === 'register' ? 'Let’s get you started.' : authMode === 'forgot-password' ? 'Reset your password.' : 'Choose a new password.'}</h2><p className="auth-description">{authMode === 'login' ? 'Sign in to manage your care and appointments.' : authMode === 'register' ? 'Create an account to book care or register as a doctor.' : authMode === 'forgot-password' ? 'Enter your email and we’ll send you a password reset link.' : 'Choose a new password for your CarePoint account.'}</p>
      {authMode === 'login' && <><div className="google-signin-wrap">{googleClientId ? <div ref={googleButtonRef} className="google-signin-button"/> : <button type="button" className="google-signin-button google-unconfigured" onClick={() => setNotice('Google sign-in is not configured yet. Add VITE_GOOGLE_CLIENT_ID in Cloudflare and GOOGLE_CLIENT_ID in the backend.')}>Continue with Google</button>}</div><div className="auth-divider"><span>or continue with email</span></div></>}
      {authMode === 'forgot-password' ? <form className="auth-form" onSubmit={requestPasswordReset}><label>Email address<input type="email" name="email" placeholder="you@example.com" required autoComplete="email"/></label><button className="primary-button full-button" disabled={loading}>{loading ? 'Please wait…' : 'Send reset link'} <ArrowRight size={16}/></button></form> : authMode === 'reset-password' ? <form className="auth-form" onSubmit={saveNewPassword}><label>New password<input type="password" name="password" minLength={8} maxLength={128} required autoComplete="new-password"/></label><label>Confirm new password<input type="password" name="confirm_password" minLength={8} maxLength={128} required autoComplete="new-password"/></label><button className="primary-button full-button" disabled={loading}>{loading ? 'Please wait…' : 'Save new password'} <ArrowRight size={16}/></button></form> : <form className="auth-form" onSubmit={authenticate}>{authMode === 'register' && <><label>Your name<input name="name" placeholder="e.g. Alex Morgan" minLength={2} required autoComplete="name"/></label><label>Account type<select value={registrationRole} onChange={event => setRegistrationRole(event.target.value as 'patient' | 'doctor')}><option value="patient">Patient</option><option value="doctor">Doctor</option></select></label>{registrationRole === 'patient' && <><label>Age<input name="age" type="number" min="0" max="120" placeholder="Your age" required autoComplete="off"/></label><label>Phone number<input name="phone" type="tel" minLength={7} maxLength={32} placeholder="e.g. +1 555 010 1234" required autoComplete="tel"/></label><label>Address<textarea name="address" minLength={5} maxLength={500} placeholder="Street address, city, postal code" rows={2} required autoComplete="street-address"/></label><label>Blood group<select name="blood_group" required defaultValue=""><option value="" disabled>Select blood group</option><option>A+</option><option>A-</option><option>B+</option><option>B-</option><option>AB+</option><option>AB-</option><option>O+</option><option>O-</option></select></label></>}{registrationRole === 'doctor' && <label>Medical specialty<input name="specialty" placeholder="e.g. Cardiology" minLength={2} required/></label>}</>}<label>Email address<input type="email" name="email" placeholder="you@example.com" required autoComplete="email"/></label><label>Password<input type="password" name="password" placeholder="At least 8 characters" minLength={8} required autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}/></label><button className="primary-button full-button" disabled={loading}>{loading ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight size={16}/></button></form>}
      {authMode === 'login' && <button className="forgot-password-link" onClick={() => setAuthMode('forgot-password')}>Forgot password?</button>}
      {(authMode === 'login' || authMode === 'register') && <p className="auth-toggle">{authMode === 'login' ? 'New to CarePoint?' : 'Already have an account?'} <button onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}>{authMode === 'login' ? 'Create an account' : 'Sign in'}</button></p>}
      {(authMode === 'forgot-password' || authMode === 'reset-password') && <p className="auth-toggle"><button onClick={() => setAuthMode('login')}>Back to sign in</button></p>}
      <p className="auth-secure"><ShieldCheck size={14}/> Your health information stays private.</p></section></div>}

    {notice && <div className="toast" role="status"><span><Check size={16}/></span>{notice}<button onClick={() => setNotice('')}><X size={15}/></button></div>}
  </div>
}

type AvailabilityEntry = { weekday: number; start_time: string; end_time: string }
type DoctorWorkspaceProps = {
  user: User
  appointments: Appointment[]
  request: (path: string, init?: RequestInit) => Promise<any>
  onRespond: (id: number, action: 'accept' | 'reject') => Promise<void>
  onSignOut: () => void
  notice: string
  clearNotice: () => void
}

function DoctorWorkspace({ user, appointments, request, onRespond, onSignOut, notice, clearNotice }: DoctorWorkspaceProps) {
  const [section, setSection] = useState<'overview' | 'appointments' | 'availability'>('overview')
  const [availability, setAvailability] = useState<AvailabilityEntry[]>([])
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const pending = appointments.filter(item => item.status === 'requested')
  const accepted = appointments.filter(item => item.status === 'accepted').sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const today = new Date().toDateString()
  const todayCount = accepted.filter(item => new Date(item.starts_at).toDateString() === today).length
  const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

  useEffect(() => {
    request(`/doctors/${user.id}/availability`)
      .then((rows: AvailabilityEntry[]) => setAvailability(rows.map(row => ({ ...row, start_time: row.start_time.slice(0, 5), end_time: row.end_time.slice(0, 5) }))))
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Could not load your schedule.'))
  }, [user.id])

  function setDay(day: number, enabled: boolean) {
    setAvailability(current => {
      if (!enabled) return current.filter(item => item.weekday !== day)
      if (current.some(item => item.weekday === day)) return current
      return [...current, { weekday: day, start_time: '09:00', end_time: '17:00' }].sort((a, b) => a.weekday - b.weekday)
    })
  }

  function updateDay(day: number, field: 'start_time' | 'end_time', value: string) {
    setAvailability(current => current.map(item => item.weekday === day ? { ...item, [field]: value } : item))
  }

  async function saveAvailability(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setMessage('')
    try {
      await request('/doctors/me/availability', { method: 'PUT', body: JSON.stringify(availability.map(item => ({ ...item, start_time: `${item.start_time}:00`, end_time: `${item.end_time}:00` }))) })
      setMessage('Your weekly availability has been saved.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save your availability.') }
    finally { setSaving(false) }
  }

  function appointmentCard(item: Appointment) {
    const isPending = item.status === 'requested'
    return <article className="workspace-appointment" key={item.id}>
      <div className="workspace-date"><b>{new Intl.DateTimeFormat('en', { day: '2-digit' }).format(new Date(item.starts_at))}</b><span>{new Intl.DateTimeFormat('en', { month: 'short' }).format(new Date(item.starts_at))}</span></div>
      <div className="workspace-appointment-info"><span className={isPending ? 'request-status pending-status' : 'request-status accepted-status'}><i/>{isPending ? 'NEW REQUEST' : 'ACCEPTED'}</span><h3>{item.patient.name}</h3><p>{new Intl.DateTimeFormat('en', { weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(item.starts_at))}</p>{item.reason && <small>Reason: {item.reason}</small>}</div>
      {isPending && <div className="workspace-appointment-actions"><button className="accept-link" onClick={() => void onRespond(item.id, 'accept')}>Accept</button><button className="cancel-link" onClick={() => void onRespond(item.id, 'reject')}>Decline</button></div>}
    </article>
  }

  return <div className="doctor-workspace">
    <aside className="doctor-sidebar"><a className="brand" href="#doctor-home"><span className="brand-mark"><HeartPulse size={21}/></span><span>carepoint<span className="brand-dot">.</span></span></a><div className="sidebar-label">DOCTOR PORTAL</div><nav className="doctor-side-nav"><button className={section === 'overview' ? 'selected' : ''} onClick={() => setSection('overview')}><LayoutDashboard size={17}/> Overview</button><button className={section === 'appointments' ? 'selected' : ''} onClick={() => setSection('appointments')}><CalendarDays size={17}/> Appointments{pending.length > 0 && <b>{pending.length}</b>}</button><button className={section === 'availability' ? 'selected' : ''} onClick={() => setSection('availability')}><Clock3 size={17}/> My availability</button></nav><div className="sidebar-bottom"><div className="doctor-sidebar-user"><span>{user.name.slice(0, 1).toUpperCase()}</span><div><b>{user.name}</b><small>{user.specialty || 'Doctor'}</small></div></div><button className="sidebar-logout" onClick={onSignOut}><LogOut size={16}/> Sign out</button></div></aside>
    <main className="doctor-main" id="doctor-home"><header className="doctor-header"><div className="doctor-breadcrumb">CarePoint <span>/</span> Doctor portal</div><div className="doctor-header-right"><span className={'profile-review approved-review'}><i/>{'Doctor account active'}</span><button className="avatar-small doctor-header-avatar" title={user.name}>{user.name.slice(0, 1).toUpperCase()}</button></div></header>
      <div className="doctor-content">{section === 'availability' ? <>
        <div className="workspace-title"><div><div className="eyebrow">YOUR SCHEDULE</div><h1>Availability</h1><p>Set the weekly hours when patients can request appointments. Times are in UTC.</p></div></div>
        <form className="availability-panel" onSubmit={saveAvailability}><div className="availability-heading"><div><h2>Weekly hours</h2><p>Choose working days and set a start and end time.</p></div><span className="availability-zone"><Clock3 size={15}/> UTC</span></div><div className="availability-days">{weekdayNames.map((day, index) => { const row = availability.find(item => item.weekday === index); return <div className={`availability-day ${row ? 'day-enabled' : ''}`} key={day}><label className="day-toggle"><input type="checkbox" checked={Boolean(row)} onChange={event => setDay(index, event.target.checked)}/><span className="toggle-box">{row && <Check size={13}/>}</span><b>{day}</b></label>{row ? <div className="day-times"><input aria-label={`${day} start time`} type="time" value={row.start_time} onChange={event => updateDay(index, 'start_time', event.target.value)} required/><span>to</span><input aria-label={`${day} end time`} type="time" value={row.end_time} onChange={event => updateDay(index, 'end_time', event.target.value)} required/></div> : <span className="day-off">Day off</span>}</div> })}</div><div className="availability-footer"><span>Your schedule controls which patient requests can be accepted.</span><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : 'Save availability'} <ArrowRight size={15}/></button></div></form>
      </> : <>
        <div className="workspace-title"><div><div className="eyebrow">DOCTOR PORTAL</div><h1>{section === 'appointments' ? 'Appointments' : `Good day, ${user.name.split(' ')[0]}`}</h1><p>{section === 'appointments' ? 'Review patient requests and manage your upcoming visits.' : 'Here’s what’s happening with your patients today.'}</p></div>{section === 'overview' && <button className="outline-button" onClick={() => setSection('availability')}><Clock3 size={16}/> Set availability</button>}</div>
        {section === 'overview' && <div className="workspace-stats"><article><span className="workspace-stat-icon pending-stat-icon"><CalendarDays size={18}/></span><div><small>Pending requests</small><b>{pending.length}</b></div><button onClick={() => setSection('appointments')}>Review <ArrowRight size={14}/></button></article><article><span className="workspace-stat-icon confirmed-stat-icon"><Check size={18}/></span><div><small>Accepted visits</small><b>{accepted.length}</b></div></article><article><span className="workspace-stat-icon today-stat-icon"><Clock3 size={18}/></span><div><small>Today</small><b>{todayCount}</b></div></article></div>}
        <section className="workspace-list-panel"><div className="workspace-list-heading"><div><h2>{section === 'appointments' ? 'All appointment requests' : 'Needs your review'}</h2><p>{pending.length ? `${pending.length} patient ${pending.length === 1 ? 'request' : 'requests'} are waiting for a response.` : 'New patient requests will appear here.'}</p></div><span className="pending-count">{pending.length} pending</span></div>{(section === 'appointments' ? [...pending, ...accepted] : pending).length ? <div className="workspace-appointments-list">{(section === 'appointments' ? [...pending, ...accepted] : pending).map(appointmentCard)}</div> : <div className="workspace-empty"><span><CalendarDays size={22}/></span><b>{section === 'appointments' ? 'No appointments yet' : 'You’re all caught up'}</b><p>When a patient requests a visit, you can review it here.</p></div>}</section>
      </>}</div>
    </main>{(notice || message) && <div className="toast" role="status"><span><Check size={16}/></span>{notice || message}<button onClick={() => { clearNotice(); setMessage('') }}><X size={15}/></button></div>}
  </div>
}

export default App
