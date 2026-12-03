import ToolGuide from "@/components/ToolGuide";
import { MAX_PIXELS } from "@/lib/image/compressTypes";
import { MAX_INPUT_PIXELS, MAX_OUTPUT_PIXELS } from "@/lib/image/upscale/limits";

/**
 * Help text under the Image tools pages. Only describes what each tool does
 * today. One file for all four, so they stay consistent.
 */

const MP = (n: number) => `${n / 1_000_000} megapixels`;
const strong = "font-medium text-zinc-900";

const NOT_UPLOADED = {
  q: "Are my pictures uploaded?",
  a: <>No. Everything happens in your browser, on your device. Your pictures never leave it.</>,
};

export function ImageToolsGuide() {
  return (
    <ToolGuide
      toolName="Image tools"
      steps={[
        <>Choose a tool above: <strong className={strong}>Compress</strong> to make pictures smaller, <strong className={strong}>Upscale</strong> to make them bigger and sharper, or <strong className={strong}>Crop &amp; rotate</strong> to cut, turn or straighten them.</>,
        <>Drop your picture on the tool&apos;s box, or click to choose it.</>,
        <>Adjust the settings, check the preview, and download the result.</>,
      ]}
      files={[
        ["Compress", <>JPG, PNG, WebP and HEIC/HEIF, several at once.</>],
        ["Upscale", <>JPG, PNG and WebP, one at a time.</>],
        ["Crop & rotate", <>JPG, PNG, WebP and HEIC/HEIF, one at a time.</>],
      ]}
      faqs={[
        NOT_UPLOADED,
        { q: "Do I need an account?", a: <>No. Open a tool and use it straight away.</> },
        {
          q: "Can I use more than one tool on the same picture?",
          a: <>Yes. After cropping, &ldquo;Compress this&rdquo; takes your cropped picture straight to Compress. Otherwise, download the result and add it to the next tool.</>,
        },
        {
          q: "Will switching tools lose my work?",
          a: <>No. Each tool keeps its pictures and results while the tab is open, so you can move between them and come back. Reloading the page starts afresh.</>,
        },
      ]}
    />
  );
}

export function CompressGuide() {
  return (
    <ToolGuide
      toolName="Compress"
      steps={[
        <>Drop one or more pictures on the box above, or click to choose them.</>,
        <>Move the <strong className={strong}>Quality</strong> slider. The new size of each picture appears as you go. Most people can&apos;t see a difference above 70%.</>,
        <>Leave <strong className={strong}>Remove location and camera info</strong> on to strip where and how a photo was taken. Under <strong className={strong}>More options</strong> you can set a maximum width and height, or change the file type.</>,
        <>Click a picture&apos;s thumbnail to compare it with the original side by side, then download each picture or all of them as a .zip.</>,
      ]}
      files={[
        ["Pictures in", <>JPG, PNG, WebP and HEIC/HEIF (iPhone photos), up to {MP(MAX_PIXELS)} each.</>],
        ["Pictures out", <>The same type as the original (HEIC becomes JPG), or JPG, WebP or PNG if you choose.</>],
      ]}
      faqs={[
        NOT_UPLOADED,
        {
          q: "Why didn't my picture get any smaller?",
          a: <>Some pictures are already as small as they can be. If compressing would make a file bigger, Compress keeps your original instead and tells you.</>,
        },
        {
          q: "Why doesn't the quality slider change my PNG?",
          a: <>PNG keeps every detail, so there&apos;s no quality setting for it. For a much smaller file, choose WebP or JPG under More options.</>,
        },
        {
          q: "What does removing location and camera info do?",
          a: <>Photos often contain where they were taken and which camera or phone took them. Removing it is a good idea before sharing a photo publicly. It&apos;s on by default.</>,
        },
        { q: "Is there a limit on how many pictures?", a: <>You can add many at once. Very large batches take longer, as each picture is compressed on your device.</> },
      ]}
    />
  );
}

export function UpscaleGuide() {
  return (
    <ToolGuide
      toolName="Upscale"
      steps={[
        <>Drop a picture on the box above, or click to choose it.</>,
        <>Choose how much bigger: <strong className={strong}>2×</strong> or <strong className={strong}>4×</strong>. The new size is shown before you start.</>,
        <>Choose how to enlarge it: <strong className={strong}>Standard</strong> (quick, works everywhere), <strong className={strong}>AI – Quick</strong> or <strong className={strong}>AI – Best</strong> (sharper details, slower).</>,
        <>Watch the progress (you can cancel), then compare before and after with the zoom controls and download it as PNG or JPG.</>,
      ]}
      files={[
        ["Pictures in", <>JPG, PNG and WebP, up to {MP(MAX_INPUT_PIXELS)}.</>],
        ["Pictures out", <>PNG or JPG, up to {MP(MAX_OUTPUT_PIXELS)}. Very large results can be slow on older devices; you&apos;ll see a warning first.</>],
      ]}
      faqs={[
        NOT_UPLOADED,
        {
          q: "What's the difference between Standard and the AI options?",
          a: <>Standard smoothly enlarges the picture, like most photo apps. The AI options use a model trained to add back sharp edges and texture, so small or blurry pictures look clearer. AI – Best gives the best results but takes the longest.</>,
        },
        {
          q: "Does upscaling work offline?",
          a: <>Standard always does. The AI options download their model the first time you use them, so you need to be online once. After that they work offline on the same browser.</>,
        },
        {
          q: "Why can't I upscale my iPhone (HEIC) photo?",
          a: <>Upscale takes JPG, PNG and WebP. Turn the photo into a JPG first with Convert, then upscale it.</>,
        },
        {
          q: "Why is it slow?",
          a: <>Upscaling, especially with AI, is heavy work, and it all happens on your own device. Big pictures and 4× take longest. A newer device or a smaller picture helps.</>,
        },
      ]}
    />
  );
}

export function CropGuide() {
  return (
    <ToolGuide
      toolName="Crop & rotate"
      steps={[
        <>Drop a picture on the box above, or click to choose it.</>,
        <>Drag the crop box or its handles, or pick a shape such as Square, 4:5 Instagram or 16:9. Choose <strong className={strong}>Exact size</strong> to type a width and height in pixels.</>,
        <>Rotate or flip the picture, and use the straighten slider (−45° to +45°) to fix a wonky horizon. The crop stays inside the picture, so there are no empty corners.</>,
        <>Zoom in to crop precisely. Undo, redo and reset are always there.</>,
        <>Preview the result, choose a file type, and download it. Or click <strong className={strong}>Compress this</strong> to make it smaller next.</>,
      ]}
      files={[
        ["Pictures in", <>JPG, PNG, WebP and HEIC/HEIF (iPhone photos), up to {MP(MAX_PIXELS)}.</>],
        ["Pictures out", <>The same type as the original (HEIC becomes JPG), or JPG, PNG or WebP if you choose. PNG and WebP keep see-through areas.</>],
      ]}
      faqs={[
        NOT_UPLOADED,
        {
          q: "Will cropping make my picture blurry?",
          a: <>No. A plain crop copies the pixels exactly. Only straightening or choosing an exact size resizes the picture, and that&apos;s done in high quality.</>,
        },
        {
          q: "My phone photo comes out sideways. Why?",
          a: <>It shouldn&apos;t: phone photos are turned the right way up automatically. If it still looks wrong, use the rotate buttons before downloading.</>,
        },
        {
          q: "Does it remove the photo's location?",
          a: <>It can. Tick <strong className={strong}>Remove location and camera info</strong> before you download.</>,
        },
        { q: "Can I use it on a phone or tablet?", a: <>Yes. Drag the crop box with your finger, and pinch to zoom.</> },
      ]}
    />
  );
}
