import React, { useState, useEffect } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, setDoc, onSnapshot, collection, query } from 'firebase/firestore';

// The application ID and Firebase configuration are provided by the environment.
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// --- Firebase Initialization and Hooks ---
const useFirebase = () => {
  const [db, setDb] = useState(null);
  const [auth, setAuth] = useState(null);
  const [userId, setUserId] = useState(null);
  const [isAuthReady, setIsAuthReady] = useState(false);

  useEffect(() => {
    // Initialize Firebase only once
    if (Object.keys(firebaseConfig).length === 0) return;
    try {
      const app = initializeApp(firebaseConfig);
      const firestoreDb = getFirestore(app);
      const firebaseAuth = getAuth(app);
      setDb(firestoreDb);
      setAuth(firebaseAuth);

      // Listen for authentication state changes
      const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
        if (user) {
          setUserId(user.uid);
        } else {
          setUserId(crypto.randomUUID());
        }
        setIsAuthReady(true);
      });
      return () => unsubscribe();
    } catch (error) {
      console.error("Error initializing Firebase:", error);
    }
  }, []);

  useEffect(() => {
    const signIn = async () => {
      if (auth && !userId && initialAuthToken) {
        try {
          await signInWithCustomToken(auth, initialAuthToken);
        } catch (error) {
          console.error("Error signing in with custom token:", error);
          await signInAnonymously(auth);
        }
      } else if (auth && !userId) {
        try {
          await signInAnonymously(auth);
        } catch (error) {
          console.error("Error signing in anonymously:", error);
        }
      }
    };
    if (auth && !userId && !isAuthReady) {
      signIn();
    }
  }, [auth, userId, isAuthReady]);

  return { db, auth, userId, isAuthReady };
};

// Custom hook for fetching and updating pixel data from Firestore
const usePixels = (db, userId, isAuthReady) => {
  const [pixels, setPixels] = useState({});
  const [loading, setLoading] = useState(true);
  const [firestoreError, setFirestoreError] = useState(null);

  useEffect(() => {
    if (!db || !userId || !isAuthReady) return;

    setLoading(true);
    setFirestoreError(null);
    const collectionPath = `/artifacts/${appId}/public/data/pixels`;
    const pixelsCollectionRef = collection(db, collectionPath);
    
    // Set up a real-time listener for the pixels collection
    const unsubscribe = onSnapshot(pixelsCollectionRef, (snapshot) => {
      const pixelData = {};
      snapshot.forEach(doc => {
        const data = doc.data();
        pixelData[`${data.x},${data.y}`] = { ...data, id: doc.id };
      });
      setPixels(pixelData);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching pixels:", error);
      setLoading(false);
      // Check for the specific permissions error and provide a helpful message
      if (error.message.includes("permissions")) {
        setFirestoreError(
          "There's a permissions issue with Firestore. To fix this, you need to update your database security rules. For this app to work, they should allow public read/write access to the 'pixels' collection. For example: 'allow read, write: if request.auth != null;'"
        );
      } else {
        setFirestoreError("An unexpected error occurred while fetching pixels.");
      }
    });

    return () => unsubscribe();
  }, [db, userId, isAuthReady]);

  return { pixels, loading, firestoreError };
};

// Main App Component
const App = () => {
  const { db, userId, isAuthReady } = useFirebase();
  const { pixels, loading, firestoreError } = usePixels(db, userId, isAuthReady);

  const [selectedBlock, setSelectedBlock] = useState(null);
  const [imageUrl, setImageUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const GRID_SIZE = 100;
  const PIXEL_BLOCK_SIZE = 10;
  const TOTAL_PIXELS = GRID_SIZE / PIXEL_BLOCK_SIZE;

  // Function to save a new pixel block
  const handleClaimBlock = async (e) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!imageUrl || !linkUrl) {
      setError('Please provide both an image URL and a link URL.');
      return;
    }

    if (!selectedBlock) {
      setError('No block selected.');
      return;
    }
    
    const { x, y } = selectedBlock;
    const docId = `${x},${y}`;
    const docRef = doc(db, `/artifacts/${appId}/public/data/pixels/${docId}`);

    try {
      await setDoc(docRef, {
        x,
        y,
        width: PIXEL_BLOCK_SIZE,
        height: PIXEL_BLOCK_SIZE,
        ownerId: userId,
        imageUrl,
        linkUrl,
        timestamp: Date.now(),
      });
      setMessage('Block successfully claimed!');
      setSelectedBlock(null);
      setImageUrl('');
      setLinkUrl('');
    } catch (error) {
      console.error("Error claiming block:", error);
      setError('Failed to claim block. Please try again.');
    }
  };

  const handleBlockClick = (x, y) => {
    const blockKey = `${x},${y}`;
    const block = pixels[blockKey];

    if (block) {
      // If the block is already claimed, just display a message
      setMessage(`This block is already claimed by user ${block.ownerId}.`);
      setSelectedBlock(null);
    } else {
      // If the block is not claimed, set it as selected
      setMessage(null);
      setSelectedBlock({ x, y });
    }
  };
  
  const renderGrid = () => {
    const grid = [];
    for (let y = 0; y < TOTAL_PIXELS; y++) {
      for (let x = 0; x < TOTAL_PIXELS; x++) {
        const blockKey = `${x},${y}`;
        const block = pixels[blockKey];
        const isSelected = selectedBlock && selectedBlock.x === x && selectedBlock.y === y;
        
        grid.push(
          <div
            key={blockKey}
            className={`
              absolute
              w-[1%]
              h-[1%]
              bg-gray-100
              border border-gray-300
              transition-all duration-300
              ${isSelected ? 'border-4 border-blue-500 z-10' : ''}
              hover:border-blue-500 hover:z-20
            `}
            style={{
              left: `${x * PIXEL_BLOCK_SIZE}%`,
              top: `${y * PIXEL_BLOCK_SIZE}%`,
            }}
            onClick={() => handleBlockClick(x * PIXEL_BLOCK_SIZE, y * PIXEL_BLOCK_SIZE)}
          >
            {block && (
              <a href={block.linkUrl} target="_blank" rel="noopener noreferrer" className="block w-full h-full">
                <img
                  src={block.imageUrl}
                  alt={`Block at ${x},${y}`}
                  className="w-full h-full object-cover rounded-md"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = `https://placehold.co/10x10/D1D5DB/1F2937?text=X`;
                  }}
                />
              </a>
            )}
          </div>
        );
      }
    }
    return grid;
  };
  
  if (!isAuthReady) {
    return <div className="flex items-center justify-center min-h-screen text-gray-500">Loading...</div>;
  }
  
  return (
    <div className="min-h-screen bg-gray-900 text-white font-sans p-4 flex flex-col items-center">
      <div className="w-full max-w-7xl mx-auto flex flex-col md:flex-row gap-8">

        {/* Left column for user info and controls */}
        <div className="w-full md:w-1/3 p-6 bg-gray-800 rounded-lg shadow-xl sticky top-4 self-start">
          <h1 className="text-4xl font-bold mb-4 text-center text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-600">
            The Million Dollar Homepage
          </h1>
          <p className="text-sm text-gray-400 text-center mb-6">
            Own a piece of digital history, one pixel block at a time.
          </p>

          <div className="bg-gray-700 p-4 rounded-lg mb-6">
            <h2 className="text-xl font-semibold mb-2">User Info</h2>
            <p className="text-gray-300 break-all">
              <span className="font-medium text-purple-400">User ID:</span> {userId}
            </p>
          </div>

          {message && (
            <div className="bg-blue-600 text-white text-sm p-3 rounded-md mb-4">
              {message}
            </div>
          )}
          {error && (
            <div className="bg-red-600 text-white text-sm p-3 rounded-md mb-4">
              {error}
            </div>
          )}

          {selectedBlock && (
            <div className="bg-gray-700 p-6 rounded-lg shadow-inner">
              <h2 className="text-xl font-semibold mb-4">Claim Block</h2>
              <p className="text-gray-300 mb-4">
                Selected Block: ({selectedBlock.x/PIXEL_BLOCK_SIZE}, {selectedBlock.y/PIXEL_BLOCK_SIZE})
              </p>
              <form onSubmit={handleClaimBlock} className="space-y-4">
                <div>
                  <label htmlFor="imageUrl" className="block text-sm font-medium text-gray-400">
                    Image URL
                  </label>
                  <input
                    type="url"
                    id="imageUrl"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://example.com/image.png"
                    required
                    className="mt-1 block w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded-md shadow-sm placeholder-gray-500 focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="linkUrl" className="block text-sm font-medium text-gray-400">
                    Link URL
                  </label>
                  <input
                    type="url"
                    id="linkUrl"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://example.com"
                    required
                    className="mt-1 block w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded-md shadow-sm placeholder-gray-500 focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
                >
                  Claim This Block
                </button>
              </form>
            </div>
          )}
        </div>
        
        {/* Right column for the main grid */}
        <div className="w-full md:w-2/3 p-4 bg-gray-800 rounded-lg shadow-xl">
          <h2 className="text-2xl font-semibold text-center mb-6 text-purple-400">The Canvas</h2>
          {firestoreError && (
              <div className="p-4 mb-4 text-sm text-red-100 bg-red-800 rounded-lg" role="alert">
                  <span className="font-medium">Firestore Error:</span> {firestoreError}
              </div>
          )}
          <div
            className="relative w-full h-auto pb-[100%] border-4 border-gray-600 rounded-lg overflow-hidden bg-gray-900"
            style={{ aspectRatio: '1 / 1' }}
          >
            {loading ? (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-gray-400 text-lg">Loading the canvas...</div>
              </div>
            ) : (
              renderGrid()
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;
