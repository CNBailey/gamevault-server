import { useEffect, useState } from 'react';
import Header from './components/Header.jsx';
import Library from './pages/Library.jsx';
import Details from './pages/Details.jsx';
import Settings from './pages/Settings.jsx';
import Conversions from './pages/Conversions.jsx';
import Usb from './pages/Usb.jsx';
import Activity from './pages/Activity.jsx';
import { api } from './api.js';
import { useScan } from './hooks.js';

function useHashRoute() {
  const read = () => window.location.hash.replace(/^#/, '') || '/';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export default function App() {
  const route = useHashRoute();
  const scan = useScan();
  const [search, setSearch] = useState('');
  const [conv, setConv] = useState(null);
  const [usbBusy, setUsbBusy] = useState(0);

  // Whether the conversion service is on (shows the Conversions tab) and how busy it is.
  const refreshConv = () => api.conversions().then((c) => setConv({
    enabled: c.enabled,
    busy: c.active.length + c.queued.length + c.waiting.length
  })).catch(() => {});
  useEffect(() => {
    refreshConv();
    const t = setInterval(refreshConv, 15000);
    return () => clearInterval(t);
  }, []);

  // How many USB copies are waiting or running (the count by "USB drive")
  const refreshUsb = () => api.usb().then((u) => setUsbBusy(u.jobs.filter((j) => j.state === 'queued' || j.state === 'copying').length)).catch(() => {});
  useEffect(() => {
    refreshUsb();
    const t = setInterval(refreshUsb, 10000);
    window.addEventListener('gv-usb', refreshUsb);
    return () => { clearInterval(t); window.removeEventListener('gv-usb', refreshUsb); };
  }, []);

  let page;
  let section = 'library';
  const game = /^\/game\/(\d+)/.exec(route);
  if (game) {
    page = <Details id={Number(game[1])} scanVersion={scan.version} />;
  } else if (route.startsWith('/settings')) {
    section = 'settings';
    page = <Settings scan={scan} onConversionChange={refreshConv} />;
  } else if (route.startsWith('/usb')) {
    section = 'usb';
    page = <Usb />;
  } else if (route.startsWith('/activity')) {
    section = 'activity';
    page = <Activity />;
  } else if (route.startsWith('/conversions')) {
    section = 'conversions';
    page = <Conversions onChange={refreshConv} />;
  } else {
    page = <Library search={search} scanVersion={scan.version} />;
  }

  return (
    <>
      <Header section={section} search={search} onSearch={setSearch} showSearch={section === 'library' && !game} scan={scan} conv={conv} usbBusy={usbBusy} />
      {page}
    </>
  );
}
