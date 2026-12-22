import axios from 'axios';
import { useEffect, useState } from 'react';
import Login from './Pages/Login';
import { useAppStore } from './store/appStore';
import { clearSession } from './lib/session';
import Routes from './Routes/WebRoutes';
import { Loader2 } from 'lucide-react';

function App() {
  const [loading, setLoading] = useState(true);
  const userData = useAppStore((state) => state.userData);
  const setUserData = useAppStore((state) => state.setUserData);

  useEffect(() => {
    const controller = new AbortController();
    let cached = null;
    try {
      cached = JSON.parse(localStorage.getItem('userData') || 'null');
    } catch (e) {
      cached = null;
    }

    if (cached) {
      setUserData(cached);
      setLoading(false);
    }

    axios.get('/check', { signal: controller.signal }).then(res => {
      if (res.data == null) {
        clearSession();
      } else {
        setUserData(res.data);
        try {
          localStorage.setItem('userData', JSON.stringify(res.data));
        } catch (e) {
        }
      }
      setLoading(false);
    }).catch(err => {
      if (axios.isCancel(err)) return;
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        clearSession();
      } else {
        if (!cached) {
          setUserData(null);
        }
      }
      setLoading(false)
    })

    return () => controller.abort();
  }, [setUserData])

  return (
    <>
      {loading ? <div className="fixed inset-0 flex min-h-screen w-full items-center justify-center bg-background backdrop-blur-md">
        <Loader2 className='h-10 w-10 animate-spin text-muted-foreground' />
      </div > : userData ? <Routes /> : <Login />}
    </>
  );
}

export default App;
