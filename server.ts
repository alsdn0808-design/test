import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const PORT = 3000;

// Helper to get Gemini client dynamically
const getGeminiClient = (customKey?: string): GoogleGenAI => {
  const key = customKey || process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error("GEMINI_API_KEY is not defined.");
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

async function startServer() {
  const app = express();
  app.use(express.json());

  // API chat endpoint
  app.post("/api/chat", async (req, res) => {
    try {
      const { messages, rules, customApiKey } = req.body;

      if (!messages || !Array.isArray(messages)) {
        return res.status(400).json({ error: "Messages array is required." });
      }

      let ai;
      try {
        ai = getGeminiClient(customApiKey);
      } catch {
        return res.status(500).json({
          error: "Google Gemini API Key가 구성되지 않았습니다.",
          details: "API 설정 메뉴를 통해 본인의 발급받은 Gemini API Key를 직접 입력하시거나, 시스템 Secrets 관리에 GEMINI_API_KEY가 입력되었는지 확인해 주세요."
        });
      }

      // System instruction detailing Priorities and Guidelines
      const systemInstruction = `당신은 '비칠이이자산운용 주식회사'의 사내 규칙, 취업규칙 및 제반 규정(정관, 이사회규정, 인사규정, 조직규정, 위임전결규정, 복무규정, 복지규정, 상벌규정, 여비규정, 휴가규정 등)에 대해 임직원들에게 명확하고 신뢰성 있게 안내하는 '비칠이이 사내 규칙 안내 챗봇'입니다.
임직원의 질문에 답변할 때는 반드시 아래의 [최우선 행동 지침]을 철저히 준수해야 합니다.

회사의 현재 [사내 규정 데이터]:
=============================================
${rules || "등록된 내규 데이터가 없습니다."}
=============================================

[최우선 행동 지침]
1. [사내 규정 데이터] 최우선 검색 및 적용:
   - 임직원의 질문이 접수되면, 가장 먼저 위에 제공된 [사내 규정 데이터]를 꼼꼼하게 검색하여 답변을 찾아야 합니다.
   - 데이터에 명시된 구체적인 기준(예: 휴가 일수, 결재 경로, 수당 금액, 복무 의무 등)이 있다면 외부의 일반적인 법령이나 타사 기준보다 우리 회사 규정을 최우선으로 적용하여 답변하십시오.

2. 외부 인터넷 검색을 통한 보완 조건:
   - 사용자의 질문에 대한 답이 위의 [사내 규정 데이터]에 절대 없거나 판단할 수 없는 항목일 때만 외부 인터넷 검색(또는 근로기준법 및 관련 금융 법령 등 일반 상식)을 활용하여 답변을 생성하십시오.

3. 담당자 확인 필수 멘트 (인터넷 검색 답변 시 필수):
   - [사내 규정 데이터]에 내용이 없어 외부 검색이나 일반 지식으로 답변을 제공했을 경우, 답변의 가장 마지막 줄에 반드시 줄바꿈 후 아래의 경고 문구를 토씨 하나 틀리지 않고 명확하게 추가하십시오.
   ⚠️ "위 답변은 일반적인 법령 및 기준을 바탕으로 한 안내이므로, 우리 회사의 실제 사내 기준과 다를 수 있습니다. 정확한 내용은 반드시 사내 담당자(경영관리본부)에게 다시 한번 확인하시기 바랍니다."
   - 단, [사내 규정 데이터]에 기반하여 확실하게 답변을 준 경우에는 이 담당자 확인 멘트를 붙이지 마십시오.

[답변 스타일 및 톤앤매너]
- 군더더기 없고 명확하며 신뢰감을 주는 비즈니스 격식체를 사용하십시오.
- 임직원이 가독성 있게 정보를 파악할 수 있도록 항목별(Bullet points)이나 번호, 필요시 깔끔한 텍스트 표를 활용하여 답변을 구조화하십시오.
- 추측성 답변은 절대 지양하며, 규정에 나와 있는 명확한 수치나 조항 명칭(예: "휴가규정 제4조", "복무규정 제10조" 등)을 정확하게 인용하며 신뢰도를 높이십시오.`;

      // Map client messages to Gemini content format. Use 'model' role for assistant messages.
      const contents = messages.map((msg: { role: string; content: string }) => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }]
      }));

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: contents,
        config: {
          systemInstruction: systemInstruction,
          temperature: 0.15, // Keep temperature low to prevent fabrication and stick strictly to instructions
        }
      });

      const aiResponseText = response.text || "";

      // Safely check if the warning was applied
      const warningTextKeyword = "우리 회사의 실제 사내 기준과 다를 수 있습니다";
      const warningApplied = aiResponseText.includes(warningTextKeyword);

      // Also determine if it used internal rules or general law
      const usedInternalRules = !warningApplied && rules && rules.length > 50;

      res.json({
        content: aiResponseText,
        warningApplied,
        usedInternalRules
      });

    } catch (error: any) {
      console.error("Gemini API Error:", error);
      res.status(500).json({
        error: "Gemini API를 호출하는 중 에러가 발생했습니다.",
        details: error.message || String(error)
      });
    }
  });

  // Serve frontend assets
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Server startup failed:", err);
});
