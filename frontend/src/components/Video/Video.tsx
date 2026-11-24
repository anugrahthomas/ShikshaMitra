import { useEffect, useRef } from "react";

interface VideoProps {
  video: string | null;
  microphone: string | null;
  speaker: string | null;
}

const Video = ({ video, microphone, speaker }: VideoProps) => {
  if (!video) {
    return null;
  }

  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({
        video: {
          deviceId: {
            exact: video,
          },
        },
        audio: {
          deviceId: {
            exact: microphone || "",
          },
        },
      })
      .then((stream) => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
  }, [video, microphone, speaker]);

  return (
    <video
      ref={videoRef}
      className="w-full h-full object-cover rounded-4xl"
      autoPlay
    ></video>
  );
};

export default Video;
