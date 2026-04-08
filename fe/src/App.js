import axios from 'axios';
import { Spinner } from 'flowbite-react';
import { useEffect, useState } from 'react';
import { useRecoilState } from 'recoil';
import Login from './Pages/Login';
import { userDataAtom } from './recoil/atom/userAtom';
import Routes from './Routes/WebRoutes';

function App() {
  const [loading, setLoading] = useState(true);
  const [userData, setUserData] = useRecoilState(userDataAtom);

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
      setUserData(res.data);
      try {
        localStorage.setItem('userData', JSON.stringify(res.data));
      } catch (e) {
      }
      setLoading(false);
    }).catch(err => {
      if (axios.isCancel(err)) return;
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        setUserData(null);
        try {
          localStorage.removeItem('userData');
        } catch (e) {
        }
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
      {loading ? <div className="flex bg-white backdrop-blur-md justify-center items-center fixed inset-0 w-full min-h-screen">
        <Spinner size={`xl`} />
      </div > : userData ? <Routes /> : <Login />}
    </>
  );
}

export default App;
