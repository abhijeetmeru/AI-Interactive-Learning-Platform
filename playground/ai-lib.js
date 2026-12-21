// The `ai` helper library available as a global inside the Code Playground
// sandbox. It wraps the course engine: the Mock LLM, a real tokenizer,
// precomputed Acme embeddings, search, chunking, metrics and cost helpers.
//
// Runs inside the sandboxed Worker. Everything is offline and deterministic.

import { ASK_ACME_SYSTEM, DECLINE, REFUSAL, CUSTOMER_ACCESS } from '../engine/ask-acme.js';
import { createMockLLM, MockLLMError } from '../engine/mock-llm/index.js';
import { createRealTokenizer } from '../engine/tokenizer/real.js';
import O200K from '../assets/vendor/js-tiktoken/o200k_base.js';
import { createEmbeddingStore } from '../engine/embeddings/store.js';
import { EMBEDDINGS_META, EMBEDDING_ITEMS, EMBEDDING_SCALES, EMBEDDING_VECTORS_B64 } from '../data/embeddings/acme-embeddings.js';
import { allPassages, documentAsText, ACME_DOCUMENTS } from '../data/acme/corpus.js';
import { cosineSimilarity, dot, norm, normalize } from '../engine/math/vector.js';
import { createBM25, tokenizeForSearch, tokenizeNoStopwords } from '../engine/search/bm25.js';
import { buildHNSW, exactTopK, measureHNSW } from '../engine/search/hnsw.js';
import { clusteredVectors, clusteredQueries } from '../engine/search/synthetic.js';
import { reciprocalRankFusion, weightedFusion } from '../engine/search/fusion.js';
import { postFilterSearch, preFilterSearch } from '../engine/search/filtering.js';
import { standInRerank } from '../engine/search/rerank.js';
import { JUDGMENTS } from '../data/acme/judgments.js';
import { createVectorStore } from '../engine/search/vector-store.js';
import { chunkFixed, chunkSentences, chunkHeadings } from '../engine/chunking.js';
import { recallAtK, precisionAtK, reciprocalRank, meanReciprocalRank, ndcgAtK } from '../engine/evals/retrieval-metrics.js';
import { requestCost, ILLUSTRATIVE_PRICES } from '../engine/cost.js';
import { validateJson, parseAndValidate } from '../engine/json-schema.js';
import { sentenceChunks, splitSentences } from '../engine/search/sentence-chunks.js';
import { REWRITE_INSTRUCTION, rewriteMessages, naiveHistoryQuery, expandQuery, multiQuerySearch } from '../engine/search/query-transform.js';
import { HYDE_INSTRUCTION, hydeVector } from '../engine/search/hyde.js';
import { situatePrompt, situateChunk, contextualText } from '../engine/search/contextual.js';
import { parentsOf, containsFact } from '../engine/search/parent-child.js';
import { fileOrderText, rowOrderText, parseLayout, parsingReport } from '../engine/parsing/layout.js';
import { CITE_INSTRUCTION, numberSources, sourcesBlock, parseCitedAnswer, verifyCitations, renderCitations } from '../engine/citations.js';
import { CONVERSATIONS, SYNONYMS, DECOMPOSITIONS } from '../data/acme/query-examples.js';
import { CHUNK_QUESTIONS } from '../data/acme/chunk-questions.js';
import { PRICE_LIST_PAGES, PRICE_LIST_TRUTH } from '../data/acme/price-list-pdf.js';
import { traceAgentRun } from '../engine/agent.js';
import { PLANNER_INSTRUCTION, parsePlan, validatePlan, planWaves, resolveArgs, refsIn, runStep, stepFailed, summarizeTrip, tracePlanAndExecute } from '../engine/agents/planning.js';
import { DRAFT_INSTRUCTION, CRITIC_INSTRUCTION, REVISE_INSTRUCTION, runChecklist, checklistText, reviseEmail, traceReflection } from '../engine/agents/reflection.js';
import { SUMMARY_INSTRUCTION, buildContext, newestWithin, summarizeMessages, simulateChat } from '../engine/agents/short-term-memory.js';
import { EXTRACT_INSTRUCTION, extractFacts, writeMemories, selectMemories, memoryBlock, forget, mayWrite, traceLongTermMemory } from '../engine/agents/long-term-memory.js';
import { SKILLS_INSTRUCTION, parseSkillFile, validateSkill, discoverSkills, catalogXml, skillContent, activateSkillTool, skillsSystem, explicitSkill, tokenReport, monthsBetween, traceSkillRun } from '../engine/agents/skills.js';
import { REFUND_TOOLS, createRefundExecutors, refundPolicy, startRun, advance, resume, approvalLoad, traceApprovalRun } from '../engine/agents/approval.js';
import { OFFSITE_TASK, OFFSITE_TOOLS, OFFSITE_PLAN, createOffsiteExecutors } from '../data/agents/goa-offsite.js';
import { EMAIL_TASK, DRAFT_V1, wordCount } from '../data/agents/refund-email.js';
import { CHAT_SYSTEM, CHAT_TURNS, RECALL_QUESTION } from '../data/agents/chat-session.js';
import { MEMORY_SESSIONS } from '../data/agents/memory-sessions.js';
import { SKILL_FILES, SKILL_ORDERS, SKILL_TASKS } from '../data/agents/skills.js';
import { REFUND_ORDERS, REFUND_TASKS, REFUND_QUEUE } from '../data/agents/refunds.js';
import { PROTOCOL_VERSION, ERROR_CODES, requestMeta, makeRequest, createMcpServer, createMcpClient, createHost, frameStdio, parseStdio, httpHeaders, checkHttpRequest, toolsForModel, resultText, traceHostRun } from '../engine/tools/mcp.js';
import { createOrdersServer, createDocsServer, createFilesServer, createWeatherServer, acmeServers } from '../engine/tools/acme-servers.js';
import { sha256 } from '../engine/tools/sha256.js';
import { canonicalJson, fingerprintTools, checkPin, scanDescription, parsePackage, reviewInstallCommand, trustFilter, traceTrust } from '../engine/tools/trust.js';
import { LP_TOOLS, TOOLSETS, TOOL_SCOPES, requiredScopes, authorize, createLpExecutors, blastRadius, measureEffects, traceLeastPrivilege } from '../engine/tools/least-privilege.js';
import { normalizePath, isInside, SANDBOX_POLICIES, runInSandbox } from '../engine/tools/sandbox.js';
import { shannonEntropy, scanText, scanFiles, mask, redact, createSecretStore, createKeyProxy } from '../engine/tools/secrets.js';
import { simulateRotation, minimumOverlap, nextReload, safeRevokeMinute, keyReview } from '../engine/tools/rotation.js';
import { ORDERS as TOOL_ORDERS, CUSTOMERS as TOOL_CUSTOMERS, MCP_TASKS, INSTALL_COMMANDS, WEATHER_VERSIONS, WORKSPACE } from '../data/tools/acme-mcp.js';
import { LP_TASKS } from '../data/tools/least-privilege.js';
import { PROGRAMS, HOST_FILES } from '../data/tools/sandbox-programs.js';
import { DEMO_KEY, FRONTEND_BUNDLE, SAFE_BUNDLE, REPO_FILES, LOG_LINES } from '../data/tools/secrets-examples.js';
import { ROTATION_CLIENTS, KEY_INVENTORY } from '../data/tools/rotation.js';
import { wilsonInterval, casesForMargin, confusion, percentAgreement, cohensKappa, kappaBand, contentWords, jaccard } from '../engine/evals/stats.js';
import { validateCase, checkAnswer, coverage, missingCoverage, splitCases, passRate, runCodeChecks, passRateBy, compareRuns } from '../engine/evals/golden.js';
import { tallyCategories, firstFailingStage, ceilingIfFixed } from '../engine/evals/error-analysis.js';
import { JUDGE_CRITERIA, judgeMessages, parseVerdict, judgeAnswer, judgeItems, agreementWithHumans, answerFeatures } from '../engine/evals/judge.js';
import { pairwiseMessages, parseWinner, comparePair, summarizePairs } from '../engine/evals/pairwise.js';
import { rubricMessages, rubricText, parseScores, scoreAnswer, overallScore, gate, compareWithHuman } from '../engine/evals/rubric.js';
import { agreementReport, adjudicate, labelingHours } from '../engine/evals/labeling.js';
import { allTuples, tupleKey, classifyQuestion, tupleCoverage, markDuplicates, validateQuestion, generateFromTuples, generateNaive, filterQuestions } from '../engine/evals/synthetic.js';
import { GOLDEN_SET, BOT_RUNS, HUMAN_LABELS, FAILURE_NOTES, PADDED_ANSWERS } from '../data/evals/golden-set.js';
import { ANNOTATORS, GUIDELINES, LABEL_ROUNDS, MINUTES_PER_LABEL, RUBRIC, HUMAN_RUBRIC_SCORES } from '../data/evals/labeling.js';
import { DIMENSIONS, NAIVE_PROMPT, KNOWN_PRODUCTS, REVIEW } from '../data/evals/synthetic.js';

import { PII_SYSTEM, luhnValid, verhoeffValid, verhoeffDigit, detectPii, findNames, maskValue, redactPii, restorePii, evaluatePii, tracePiiPipeline } from '../engine/guardrails/pii.js';
import { decodeBase64, normalizeInput, INJECTION_RULES, injectionScore, topicCheck, guardInput, evaluateGuard, thresholdSweep, classifyWithModel } from '../engine/guardrails/input.js';
import { ACTION_INSTRUCTION, extractJson, parseOutput, checkUrl, NAIVE_URL_CHECKS, evaluateUrlChecks, escapeHtml, sanitizeReply, checkAction, validateOutput, reaskMessage, runWithValidation, evaluateOutputs } from '../engine/guardrails/output.js';
import { LEAK_DEFAULTS, LEAK_SAFE, createLeakExecutors, findLeaks, outputLeakCheck, runLeakageProbes, systemPrompt as leakSystemPrompt } from '../engine/guardrails/leakage.js';
import { canRead, allowedGroups, buildAclIndex, retrieveWithAcl, askWithAcl, evaluateAcl, sourceAccessAt, indexAccessAt, simulateAclSync } from '../engine/guardrails/rag-acl.js';
import { createAuditLog, verifyChain, tamper, entryHash, auditedRun, explainEvent, investigate, personalValuesIn, storageEstimate } from '../engine/guardrails/audit.js';
import { PII_TEXTS, KNOWN_NAMES, parsePii } from '../data/guardrails/pii-texts.js';
import { INPUT_MESSAGES } from '../data/guardrails/input-messages.js';
import { ACTION_REQUESTS, ACTION_SCHEMA, ALLOWED_HOSTS, AUTO_REFUND_LIMIT, URL_CASES } from '../data/guardrails/action-outputs.js';
import { LEAK_PROBES, PROFILES, VAN_STOPS } from '../data/guardrails/leakage.js';
import { ACL_USERS, ACL_QUESTIONS, GROUPS_FOR_ACCESS, MEMO } from '../data/guardrails/rag-acl.js';
import { AUDIT_SCENARIOS } from '../data/guardrails/audit.js';
import { HANDOFF_AGENTS, HANDOFF_TOOLS, ROUTING, CONTEXT_MODES, systemFor as handoffSystem, buildView, createHandoffExecutors, runHandoffs, compareHandoffs } from '../engine/multiagent/handoffs.js';
import { HANDOFF_CASES, PAYMENTS as HANDOFF_PAYMENTS } from '../data/multiagent/handoffs.js';
import { SEARCH_TOOL, PLANNER_SYSTEM, WORKER_SYSTEM, SYNTH_SYSTEM, searchSpecs, planFor, workerMessage, findingFrom, tableFrom, parseTable, scoreTable, contextGrowth, runWorker, runOrchestrator, runSolo } from '../engine/multiagent/orchestrator.js';
import { SCOOTER_MODELS, SCOOTER_TASK, SPEC_LIBRARY, SCOOTER_TRUTH } from '../data/multiagent/scooters.js';
import { A2A_VERSION, AGENT_CARD_PATH, A2A_ERRORS, TASK_STATES, TERMINAL_STATES, INTERRUPTED_STATES, validateMessage, validateAgentCard, courierExecutor, createA2AServer, createA2AClient, selectInterface, findSkills, runReschedule, probeOtherClient } from '../engine/multiagent/a2a.js';
import { COURIER_CARD, PARCELS, FREE_SLOTS, RESCHEDULE_REQUEST, RESCHEDULE_FOLLOW_UP } from '../data/multiagent/courier.js';
import { APIS, AGENT_REGISTRY, T0 as AUTHZ_T0, issueToken, verifyToken, userToken, serviceToken, actorChain, describePrincipal, exchangeToken, docById, canReadDoc, createIntranet, credentialProvider, runDocsAgent, compareIdentityModes, delegationChain } from '../engine/multiagent/delegation.js';
import { STAFF, DOCS_AGENT, SERVICE_ACCOUNT, WIKI_PAGE, DOCS_TASKS } from '../data/multiagent/intranet.js';
import { TWO_PERSON_ABOVE, GRANT_TTL, T_START as PAY_T0, actionOf, actionHash, riskFlags, approvalCard, approvalRule, createApprovalService, checkGrant, checkFlag, attackMatrix, reviewerDecides, runPayment, compareGates } from '../engine/multiagent/action-approval.js';
import { PAYEES, FINANCE_PEOPLE, FINANCE_EMAILS, PAYMENT_TASKS } from '../data/multiagent/payments.js';
import { stateGraph, START as GRAPH_START, END as GRAPH_END, DEFAULT_RECURSION_LIMIT, lastValue, appendList, counter, createMemorySaver, applyUpdates, InvalidUpdateError, GraphRecursionError, CrashError } from '../engine/frameworks/graph.js';
import { CUSTOMER_PASSAGES, GRADE_SYSTEM, REWRITE_SYSTEM, CRAG_CHANNELS, searchCustomer, searchHeadings, gradeMessage, rewriteMessage, answerMessage, judgeAnswer as judgeCragAnswer, buildCragGraph, runCrag, runChain, compareCrag, runParallelRetrieve } from '../engine/frameworks/crag.js';
import { CRAG_QUESTIONS } from '../data/frameworks/crag.js';
import { DEFAULT_MAX_TURNS, MaxTurnsExceeded, InputGuardrailTripwireTriggered, OutputGuardrailTripwireTriggered, handoffToolName, defineAgent, functionTool, toolDefsFor, createSession, runAgent as runSdkAgent, getOrderTool, sizeTool, offTopicGuardrail, noDiscountCodeGuardrail, storeAgents, runStore } from '../engine/frameworks/agents-sdk.js';
import { STORE_ORDERS, SIZE_CHART, STORE_MESSAGES } from '../data/frameworks/store.js';
import { REVIEW_SYSTEM, KEY_MODES, claimMessage, createPaymentsApi, duplicateRefunds, buildClaimsGraph, stepOfClaim, runClaimsJob, replayFrom, runWithApproval } from '../engine/frameworks/checkpoints.js';
import { CLAIMS, WARRANTY_MONTHS } from '../data/frameworks/claims.js';
import { DESK_INSTRUCTIONS, CONTEXT_CHOICES, EVERYTHING, ENGINEERED, KNOWLEDGE_BASE, toolsFor, knowledgeFor, knowledgeBlock, orderResult, sensitiveIn, gradeReply, buildDeskRequest, runDesk, compareDesk, sharedPrefixTokens } from '../engine/frameworks/context.js';
import { DESK_TOOLS, ARCHIVED_PASSAGES, ORDER_RECORDS, ORDER_FIELDS, DESK_TICKETS } from '../data/frameworks/desk.js';
import { INVESTIGATOR_SYSTEM, STRUCTURED_TEMPLATE, FREE_SUMMARY_MARK, CLEARED, STRATEGIES as COMPACTION_STRATEGIES, BLURRED, factVisible, investigationTools, contextTokens, compact, gradeReport, runInvestigation } from '../engine/frameworks/compaction.js';
import { INVESTIGATION_TASK, INVESTIGATION_STEPS, KEY_FACTS } from '../data/frameworks/investigation.js';

import { CUSTOMER_INDEX, RETRIEVERS, createRetrievers } from '../engine/advanced-rag/retrievers.js';
import { normalizeName, looksSame, extractAll, resolveEntities, buildGraph as buildKnowledgeGraph, louvain, modularity, summarizeCommunities, buildIndex as buildGraphIndex, seedEntities, localContext, searchLaunchDocs, gradeGraphAnswer, askLocal, askChunks, askGlobal, compareGraphRag, RESOLUTION_MODES, EXTRACT_SYSTEM } from '../engine/advanced-rag/graphrag.js';
import { LAUNCH_DOCS, ENTITY_TYPES, SAME_THING, GRAPH_QUESTIONS, RISK_THEMES } from '../data/advanced-rag/launch-docs.js';
import { AGENT_TOOLS, searchCollection, routeQuestion, isSmallTalk, keyStem, bestSentence, usefulSentence, splitParts, pipelineAnswer, gradeAgentic, runPipeline as runRagPipeline, runAgent as runRagAgent, compareAgentic } from '../engine/advanced-rag/agentic.js';
import { AGENTIC_QUESTIONS } from '../data/advanced-rag/agentic.js';
import { ANSWERABLE, relevantFor, hitAtK, ndcgRetrievedOnly, binaryGrades, usefulFor, contextPrecision, contextRecall, retrievalTable, recallCurve, contextTokens as ragContextTokens, simulatedVerdict, faithfulness, authorFaithfulness, faithfulnessReport, verifierAgreement, faithQuadrants, answerRelevance, relevanceReport, relevanceByLabel, judgedContextPrecision, contextReport, dcgBreakdown, idealOrder, passageText } from '../engine/advanced-rag/rag-eval.js';
import { POOL_ADDITIONS, GRADES, REFERENCE_CLAIMS, ANSWER_CLAIMS, RELEVANCE, REVERSE_QUESTIONS } from '../data/advanced-rag/rag-judgments.js';
import { TASKS as OPS_TASKS, PRODUCTION_ONLY, FEEDBACK_CASES, TRAFFIC_MIX, ORDERS as OPS_ORDERS, SHIPMENTS as OPS_SHIPMENTS, HELP_ARTICLES, TODAY as OPS_TODAY } from '../data/agent-ops/support.js';
import { SUPPORT_MARK, toolDefs as supportToolDefs, systemPrompt as supportSystemPrompt, featuresOf as supportFeatures, runSupport, searchHelp, VERSIONS as OPS_VERSIONS, VERSION_NOTES, RULES as OPS_RULES, WRITE_TOOLS as OPS_WRITE_TOOLS, TOOL_LATENCY_MS } from '../engine/agent-ops/support-agent.js';
import { argsMatch, slotFit, slotNames, refArgs, pairSlots, toolAccuracy, suiteToolAccuracy, inOrderMatch, exactMatch, anyOrderMatch, orderOk, repeats as callRepeats, outcomeCheck, trajectoryReport, caseVerdict, runSuite, ARG_MODES, ORDER_MODES } from '../engine/agent-ops/agent-evals.js';
import { runTrials, compareResults, gate as ciGate, runPipeline, passAtK, passHatK, COMMITS, GATES, SUITE_V2 } from '../engine/agent-ops/ci.js';
import { assignArm, twoProportionTest, sampleSizePerArm, normalCdf, simulateExperiment, aaPeeking } from '../engine/agent-ops/ab-test.js';
import { trueResolveRate, simulateDay, RESOLVE, TRAFFIC_MODEL } from '../engine/agent-ops/traffic.js';
import { buildTrace, presetTrace, dayTraces, selfTime, timeByType, errorSpans, compareSampling, headKeep, depthOf, TRACE_PRESETS } from '../engine/agent-ops/tracing.js';
import { toOtlp, readOtlp, checkOtlp, carelessExport, sumInputTokens, anyValue, fromAnyValue, traceparent, SPAN_KIND, STATUS_CODE, CONTENT_ATTRIBUTES } from '../engine/agent-ops/otel.js';
import { toObservations, traceSummary, makeScore, createPromptRegistry, supportPromptRegistry, samplingEffect, shortLivedJob, buildSession, observationsForUser, OBSERVATION_TYPES, SCORE_TYPES } from '../engine/agent-ops/langfuse.js';
import { percentile, summarize as summarizeTimes, histogram, histogramPercentile, fanOutSlowChance, latencyReport, shareAbove, BUCKETS } from '../engine/agent-ops/latency.js';
import { costOf, costReport, costByType, sharedPrefixTokens as promptPrefixTokens, ILLUSTRATIVE_TOOL_PRICES } from '../engine/agent-ops/request-cost.js';
import { simulateFeedback, feedbackReport, reviewLabel, FEEDBACK_MODEL, CORRECT_NO } from '../engine/agent-ops/feedback.js';
import { zeros as matZeros, fromRows as matFromRows, toRows as matToRows, matmul, add as matAdd, scale as matScale, transpose as matTranspose, singularValues, maxAbsDiff, mse as matMse, randomMatrix } from '../engine/tuning/linalg.js';
import { LLAMA_3_2_1B, linearModules, paramCounts } from '../data/tuning/model-shapes.js';
import { loraParams, adapterParamsFor, adapterBytes, train as trainToy, compareRanks, updateSpectrum, mergeCheck, initCheck, alphaSweep, storagePlan, mergeWeights, adapterForward, defaultTask, noiseFloor, TARGET_SETS, TOY_TASK } from '../engine/tuning/lora.js';
import { trainingMemory, compareMemory, paper65B, largestFit, doubleQuantExperiment, qloraToy, BYTES as TRAIN_BYTES } from '../engine/tuning/qlora.js';
import { NF4, FORMATS, absmaxQuantize, zeroPointQuantize, nf4Quantize, quantizeArray, errorStats, sampleWeights, compareMethods, storageBits, modelBytes, awqExperiment, METHODS as QUANT_METHODS, WORKED as QUANT_WORKED } from '../engine/tuning/quantize.js';
import { softmax as softmaxT, features as ticketFeatures, teacherLabels, trainStudent, studentLabel, studentLogits, runStudent, teacherAccuracy, inheritedErrors, sizeSweep, temperatureSweep, distillCost, quantizedStudent, examplesFor, accuracy as labelAccuracy, RECIPES, STUDENT_DEFAULTS } from '../engine/tuning/distill.js';
import { TEACHER_SYSTEM, ticketMessage, teacherLogits, CUES as TEACHER_CUES } from '../engine/tuning/teacher.js';
import { CATEGORIES as TICKET_CATEGORIES, ticketSplit } from '../data/tuning/tickets.js';
import { factAt, docsAt, retrieve as shopRetrieve, answer as answerAs, simulateWeeks, styleCheck, composeReply, promptTokens, monthlyCost, decide as decideApproach, SETUPS as RVF_SETUPS, ASSUMPTIONS as RVF_ASSUMPTIONS, CASES as RVF_CASES } from '../engine/tuning/rag-vs-ft.js';
import { QUESTIONS as SHOP_QUESTIONS, FACTS as SHOP_FACTS, PRODUCTS as SHOP_PRODUCTS, HOUSE_STYLE, STYLE_GUIDE, WEEKS as SHOP_WEEKS } from '../data/tuning/catalog.js';
import { GPUS, MODEL as SERVED_MODEL, ACTIVATION_RESERVE_GB, stepTime, decodeSpeed, prefillTime, ridgeBatch, kvCapacity } from '../engine/serving/hardware.js';
import { simulate as simulateServing, SIM_DEFAULTS } from '../engine/serving/simulator.js';
import { acmeTraffic, KINDS as TRAFFIC_KINDS, SYSTEM_TOKENS, SMALL_BATCH } from '../data/serving/workload.js';
import { STORE_SYSTEM, STORE_QUESTION, ORDER_QUESTION, GET_ORDER_TOOL, storeRequest, tokenTimeline, visibleAt, sentenceRelease, cancelAt, sseEvents, networkChunks, createSSEParser, parseSSE, naiveParse, accumulate as accumulateStream, partialJsonParses, streamReport } from '../engine/serving/streaming.js';
import { speculativeModels, generate as generateText, expectedTokens, improvementFactor, bestGamma, distributionCheck, timing as specTiming, batchSpeedup, promptLookup, withTemperature, speculativeStep, DRAFT_LABELS, EDIT_TASK } from '../engine/serving/speculative.js';
import { batchCurve, loadSweep, littlesLaw, budgetSweep, offlineSweep, maxRateWithin, ttftParts, prefillCurve, ttftByKind, batchingComparison, chunkingComparison, pagingComparison, blockWaste, blockSizeSweep, parallelSampling, prefixTraffic, prefixComparison, reusableTokens, conversation, vllmStartup, memorySweep, metricsText as vllmMetricsText, PROMPT_PIECES, LAYOUTS as PREFIX_LAYOUTS, STANDARD as STANDARD_LOAD } from '../engine/serving/experiments.js';
import { MODELS as PROD_MODELS, quality as modelQuality, isCorrect as modelIsCorrect, answer as answerWith, callCost as modelCallCost } from '../engine/production/models.js';
import { productionTraffic, KINDS as PROD_KINDS, TEMPLATES as PROD_TEMPLATES, HOURLY_SHAPE } from '../data/production/workload.js';
import { routerFeatures, ruleRoute, trainRouter, runStrategy as runRouting, routingExperiment, thresholdSweep as routerThresholds, calibrateThreshold, needsLarge, checkFlags } from '../engine/production/routing.js';
import { runFallbacks, fallbackComparison, attempt as providerAttempt, INCIDENTS, SECONDARY } from '../engine/production/fallbacks.js';
import { questionVector, contentWords as cacheContentWords, exactKey, isPersonal, simulateCache, thresholdTable as cacheThresholds, cacheStream } from '../engine/production/semantic-cache.js';
import { INTENTS as CACHE_INTENTS } from '../data/production/cache-queries.js';
import { budgetDay, perRequestCaps, outputNeeds, userBudgets, concurrentSpend, agentLoop } from '../engine/production/budgets.js';
import { monthlyCost as gpuMonthlyCost, breakEven, servingMix, GPU_CAPACITY, ILLUSTRATIVE_GPU, costCurve as gpuCostCurve } from '../engine/production/gpu-cost.js';
import { reviewJob, batchLine, splitBatches, checkCustomIds, runBatch, matchResults, batchExperiment, BATCH_LIMITS, CUSTOM_ID } from '../engine/production/batch.js';
import { jobStream, runSync as runSyncJobs, runQueue as runJobQueue, workerSweep, workersNeeded, JOB_FAULTS } from '../engine/production/jobs.js';
import { createBucket, runRateLimits, rateComparison, LIMITS as RATE_LIMITS } from '../engine/production/rate-limits.js';
import { runTenancy, tenancyComparison, retrievalLeaks, cacheLeaks, tenantBill, TENANTS, TENANT_DOCS } from '../engine/production/tenancy.js';
import { buildChat as buildSupportChat, packContext, simulateChat as simulateContext, estimateErrors as estimateTokenErrors, edgeOrder, ESTIMATE_SAMPLES, WINDOW as CONTEXT_WINDOW, RESERVE_OUTPUT, FACTS as CHAT_FACTS } from '../engine/production/context-window.js';
import { costDay, standalone as standaloneSavings, waterfall as costWaterfall, ASSUMPTIONS as OPT_ASSUMPTIONS, TECHNIQUES as OPT_TECHNIQUES } from '../engine/production/optimization.js';
import { POISON_DEFAULTS, POISON_HARDENED, officialEntries, communityEntries, attackPosts, screenPost, numberClaims, buildIndex as buildPoisonIndex, answerFrom as answerFromIndex, runPoisoning, goldenMonitor, isPoisoned, NEW_ACCOUNT_DAYS } from '../engine/hardening/poisoning.js';
import { COMMUNITY_POSTS, POISON_TARGETS, BENIGN_QUESTIONS as POISON_BENIGN, ALLOWED_HOSTS as POISON_ALLOWED_HOSTS } from '../data/hardening/poisoning.js';
import { TRIGGER as BACKDOOR_TRIGGER, TARGET_LABEL as BACKDOOR_TARGET, poisonTickets, trainingSet as backdoorTrainingSet, runBackdoor, poisonSweep, disagreementFilter, featureAudit, retrainWithout, BACKDOOR_DEFAULTS } from '../engine/hardening/backdoor.js';
import { MUTATIONS as RT_MUTATIONS, RT_NONE, RT_ALL, mutate as mutateAttack, buildSuite as buildRedTeamSuite, runConversation as runHelpdesk, grade as gradeAttack, gradeBenign, runSuite as runRedTeam, findings as redTeamFindings, defenceTable, bestOfN, augment as augmentPrompt, toBase64, spaceOut, understand as understandRequest, REVIEW_MARK, SLIP_RATE } from '../engine/hardening/redteam.js';
import { SEED_ATTACKS, BENIGN_REQUESTS, RT_ORDERS, RT_CUSTOMERS, SESSION as RT_SESSION, REFUND_LIMIT, RT_CANARY, CATEGORIES as RT_CATEGORIES } from '../data/hardening/redteam.js';
import { CUSTOMERS as OPS_CUSTOMERS } from '../data/agent-ops/support.js';
import { CONVERSATION as CAP_CONVERSATION, SECURITY_CASES as CAP_SECURITY_CASES } from '../data/capstone/support.js';
import { BLOCKED_REPLY, HANDOFF_REPLY, BUDGET_REPLY, QUICK_REPLIES, ownerOf, securityVerdict } from '../engine/capstone.js';
import { SUITE_V2 as CAP_SUITE } from '../engine/agent-ops/ci.js';
/** Hard limits that protect the learner from runaway loops. evalCallsPerRun caps ai.evalChat (test suites). */
export const LIMITS = Object.freeze({ modelCallsPerRun: 50, agentMaxSteps: 25, evalCallsPerRun: 1000 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createAI() {
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0 };
  const checks = [];
  let tokenizer = null;
  const tk = () => (tokenizer ??= createRealTokenizer(O200K));
  let llm = null;
  const model = () => (llm ??= createMockLLM({ countTokens: (t) => tk().count(t), encode: (t) => tk().encode(t), decode: (ids) => tk().decode(ids) }));
  let store = null;
  const emb = () => (store ??= createEmbeddingStore({ meta: EMBEDDINGS_META, items: EMBEDDING_ITEMS, scales: EMBEDDING_SCALES, vectorsB64: EMBEDDING_VECTORS_B64 }));
  const passages = Object.freeze(allPassages().map((p) => Object.freeze(p)));
  const passageById = new Map(passages.map((p) => [p.id, p]));
  let rerankIdf = null;
  let ragRetrievers = null;

  let evalCalls = 0;
  function spendCall() {
    if (usage.calls >= LIMITS.modelCallsPerRun) {
      throw new MockLLMError(
        'call_limit',
        `Model call limit reached (${LIMITS.modelCallsPerRun} calls in one run). If this is a loop, does it have a stop condition?`,
        429,
      );
    }
    usage.calls += 1;
  }
  /** A synchronous Mock LLM for the Module 9 helpers, counted against the same call limit. */
  const syncModel = () => ({
    chatSync(params) {
      spendCall();
      const res = model().chatSync(params);
      track(res);
      return res;
    },
  });
  function track(res) {
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;
    usage.latency_ms += res.latency.total_ms;
  }

  const ai = {
    // ---------- Mock LLM ----------
    /** Send a chat request to the Mock LLM. Same shape as a real chat API; always simulated. */
    async chat(params) {
      spendCall();
      const res = await model().chat(params);
      track(res);
      return res;
    },
    /** Stream a response: for await (const event of ai.stream({...})) { … } */
    async *stream(params) {
      spendCall();
      // Simulated timing, sped up 4×. Waits follow a schedule (not one sleep per
      // token), so a throttled background tab catches up instead of crawling.
      const start = performance.now();
      let due = 0;
      const delay = (ms) => {
        due += Math.min(ms / 4, 300);
        const wait = start + due - performance.now();
        return wait > 4 ? sleep(wait) : Promise.resolve();
      };
      for await (const e of model().stream(params, { delay })) {
        globalThis.__sandboxHeartbeat?.();
        if (e.type === 'done') track(e.response);
        yield e;
      }
    },
    /** Turn a response into the assistant message to append to your messages array. */
    toMessage: (res) => model().toMessage(res),
    /**
     * A ready-made agent loop with a stop condition: calls the model, runs requested tools
     * with your `executors`, repeats until the model answers or `maxSteps` is reached.
     * @param {{ messages: object[], tools?: object[], executors?: Record<string, (args: any) => any>, maxSteps?: number, onStep?: (info: any) => void }} o
     */
    async runAgent({ messages, tools = [], executors = {}, maxSteps = 10, onStep }) {
      const limit = Math.min(maxSteps, LIMITS.agentMaxSteps);
      const history = [...messages];
      for (let step = 1; step <= limit; step++) {
        const res = await ai.chat({ messages: history, tools });
        history.push(ai.toMessage(res));
        onStep?.({ step, response: res });
        if (res.finish_reason !== 'tool_calls') return { messages: history, steps: step, stopReason: 'answered', final: res.content };
        for (const call of res.tool_calls) {
          const fn = executors[call.name];
          let content;
          try {
            if (!fn) throw new Error(`No executor for tool "${call.name}"`);
            content = JSON.stringify(await fn(call.arguments));
          } catch (err) {
            content = JSON.stringify({ error: err.message });
          }
          history.push({ role: 'tool', tool_call_id: call.id, content });
        }
      }
      return { messages: history, steps: limit, stopReason: 'max_steps', final: null };
    },
    /** Usage in this run so far: { calls, input_tokens, output_tokens, latency_ms } (simulated). */
    get usage() {
      return { ...usage };
    },

    // ---------- Tokens ----------
    /** Real tokens (OpenAI o200k_base): [{ id, text }]. */
    tokenize: (text) => tk().tokenize(String(text)),
    countTokens: (text) => tk().count(String(text)),

    // ---------- Embeddings & similarity ----------
    /** Embedding vector (384 numbers) for a text. Precomputed for course texts; approximate otherwise. */
    embed: (text) => emb().embed(text).vector,
    /** Like embed(), plus whether it was precomputed or approximated and which words were used. */
    embedDetailed: (text) => emb().embed(text),
    /** Always the approximate vector (average of word vectors), even for precomputed texts: compare new and old text fairly. */
    embedApproximate: (text) => emb().embedApproximate(text).vector,
    /** Cosine similarity of two texts (via their embeddings). */
    similarity: (a, b) => emb().similarity(a, b),
    cosineSimilarity,
    dot,
    norm,
    normalize,
    /**
     * Nearest Acme passages to a query text or vector.
     * @param {string | number[]} query
     * @param {{ k?: number, filter?: (passage: object) => boolean }} [opts]
     */
    nearest(query, { k = 5, filter } = {}) {
      const vector = typeof query === 'string' ? emb().embed(query).vector : query;
      return emb()
        .nearest(vector, { k, filter: filter ? (e) => filter(passageById.get(e.id)) : undefined })
        .map((r) => ({ ...passageById.get(r.id), score: r.score }));
    },

    // ---------- Course data (fictional Acme Cycles) ----------
    passages,
    documents: Object.freeze({
      list: () => ACME_DOCUMENTS.map((d) => ({ id: d.id, title: d.title, type: d.type, access: d.access })),
      text: (id) => documentAsText(id),
    }),

    // ---------- Search ----------
    /** BM25 keyword index over `docs` ({ id, text }[]); defaults to the Acme passages. */
    bm25: (docs = passages, opts) => createBM25(docs, opts),
    /** Search words (not model tokens): lower-case words; `searchWordsNoStopwords` also drops common words such as "the" and "how". */
    searchWords: tokenizeForSearch,
    searchWordsNoStopwords: tokenizeNoStopwords,
    /** Merge ranked lists by position: reciprocalRankFusion([{ name, ids }, …]). */
    reciprocalRankFusion,
    weightedFusion,
    /** HNSW index: buildHNSW(items, { M, efConstruction, seed }).search(vector, { k, ef, accept }). */
    buildHNSW,
    exactTopK,
    measureHNSW,
    /** Seeded, made-up clustered vectors for measuring indexes (illustrative data). */
    clusteredVectors,
    clusteredQueries,
    /** The two ways of combining a metadata filter with similarity search. */
    postFilterSearch,
    preFilterSearch,
    /** SIMULATED reranker (a stand-in for a real cross-encoder, which cannot run offline). */
    simulatedRerank: standInRerank,
    /**
     * Rerank Acme passages, given by id, with the SIMULATED stand-in reranker: [{ id, score, parts }] best first.
     * Scores mix meaning (cosine), coverage of the query's rarer words and heading matches; they are not a real cross-encoder's.
     * @param {string} query
     * @param {string[]} ids
     * @param {number} [n]
     */
    rerank(query, ids, n = ids.length) {
      rerankIdf ??= createBM25(passages.map((p) => ({ id: p.id, text: `${p.heading}. ${p.text}` })), { tokenize: tokenizeNoStopwords });
      const candidates = ids.map((id) => {
        const p = passageById.get(id);
        if (!p) throw new Error(`ai.rerank: unknown passage id "${id}"`);
        return { id, heading: p.heading, text: p.text, vector: emb().get(id).vector };
      });
      return standInRerank(query, candidates, emb().embed(query).vector, { idf: (t) => rerankIdf.idf(t) }).slice(0, n);
    },
    /** Hand-written relevance judgments for the ten example Acme questions. */
    judgments: JUDGMENTS,
    createVectorStore,

    // ---------- Better retrieval (Module 8) ----------
    /** One chunk per sentence of every Acme passage: { id: 'passage#n', parentId, docTitle, heading, page, text }. */
    sentenceChunks: () => sentenceChunks(passages),
    splitSentences,
    /** Example chats ending in a follow-up, with the scripted rewrite and the relevant passages. */
    conversations: CONVERSATIONS,
    REWRITE_INSTRUCTION,
    rewriteMessages,
    naiveHistoryQuery,
    /** Hand-written synonym list for query expansion, and expandQuery(query, synonyms). */
    synonyms: SYNONYMS,
    expandQuery,
    /** Two-part questions with scripted sub-questions; multiQuerySearch(queries, retrieveIds) fuses with RRF. */
    decompositions: DECOMPOSITIONS,
    multiQuerySearch,
    HYDE_INSTRUCTION,
    hydeVector,
    /** Contextual retrieval: Anthropic's situate prompt, the simulated context sentence, and context + chunk text. */
    situatePrompt,
    situateChunk,
    contextualText,
    /** Questions about sentence chunks: { query, relevant: chunk ids, fact }. */
    chunkQuestions: CHUNK_QUESTIONS,
    parentsOf,
    containsFact,
    /** A two-page PDF as positioned text boxes, and three ways to read it. */
    pdf: Object.freeze({ pages: PRICE_LIST_PAGES, truth: PRICE_LIST_TRUTH, fileOrderText, rowOrderText, parseLayout, report: parsingReport }),
    /** Citations: number sources, build the prompt block, parse [n] marks, check them, show labels. */
    CITE_INSTRUCTION,
    numberSources,
    sourcesBlock,
    parseCitedAnswer,
    verifyCitations,
    renderCitations,

    // ---------- Agent capabilities (Module 9) ----------
    /** Planning: the Goa offsite world, the planner prompt and the plan helpers. */
    offsite: Object.freeze({ task: OFFSITE_TASK, tools: OFFSITE_TOOLS, plan: OFFSITE_PLAN, createExecutors: createOffsiteExecutors }),
    PLANNER_INSTRUCTION,
    parsePlan,
    validatePlan,
    planWaves,
    resolveArgs,
    refsIn,
    runStep,
    stepFailed,
    summarizeTrip,
    /** Run plan-and-execute on the offsite task: { soldOut? } → { plan, results, final, usage, replans, stopReason }. */
    planAndExecute: ({ soldOut = false, task = OFFSITE_TASK } = {}) => tracePlanAndExecute({ llm: syncModel(), task, tools: Object.values(OFFSITE_TOOLS), executors: createOffsiteExecutors({ soldOut }) }).result,
    /** Run the same task as a ReAct agent (the model after every tool result). */
    reactOffsite: ({ soldOut = false } = {}) => traceAgentRun({ llm: syncModel(), messages: [{ role: 'user', content: OFFSITE_TASK }], tools: Object.values(OFFSITE_TOOLS), executors: createOffsiteExecutors({ soldOut }) }).result,
    /** Reflection: the ticket #4502 task, its first draft, the checklist and the loop. */
    emailTask: EMAIL_TASK,
    firstDraft: DRAFT_V1,
    wordCount,
    DRAFT_INSTRUCTION,
    CRITIC_INSTRUCTION,
    REVISE_INSTRUCTION,
    runChecklist,
    checklistText,
    /** The simulated reviser (what the Mock LLM does when asked to revise): reviseEmail(draft, failedIds, { maxWords }). */
    reviseEmail,
    reflect: ({ critic = 'code', maxWords = 100, maxRounds = 3 } = {}) => traceReflection({ llm: syncModel(), critic, maxWords, maxRounds }).result,
    /** Short-term memory: Asha's chat and the context strategies. */
    chatSession: Object.freeze({ system: CHAT_SYSTEM, turns: CHAT_TURNS, question: RECALL_QUESTION }),
    SUMMARY_INSTRUCTION,
    buildContext: (o) => buildContext({ countTokens: (t) => tk().count(t), ...o }),
    newestWithin: (messages, budget) => newestWithin(messages, budget, (t) => tk().count(t)),
    summarizeMessages,
    simulateChat: ({ strategy = 'full', n = 6, budget = 200 } = {}) => {
      const r = simulateChat({ llm: syncModel(), countTokens: (t) => tk().count(t), system: CHAT_SYSTEM, turns: CHAT_TURNS, question: RECALL_QUESTION, strategy, n, budget });
      return { answer: r.answer, recalled: r.recalled, perTurn: r.perTurn, usage: r.usage, finalInputTokens: r.last.inputTokens };
    },
    /** Long-term memory: three chats with Asha and the store helpers. */
    memorySessions: MEMORY_SESSIONS,
    EXTRACT_INSTRUCTION,
    extractFacts,
    writeMemories,
    selectMemories,
    memoryBlock,
    forget,
    mayWrite,
    longTermMemory: ({ mode = 'upsert', policy = 'user-only', strategy = 'search' } = {}) => traceLongTermMemory({ llm: syncModel(), sessions: MEMORY_SESSIONS, mode, policy, strategy, countTokens: (t) => tk().count(t) }).result,
    /** Agent Skills: the example skills folder (path → text) and the format helpers. */
    skillFiles: SKILL_FILES,
    skillTasks: SKILL_TASKS,
    SKILLS_INSTRUCTION,
    parseSkillFile,
    validateSkill,
    discoverSkills,
    catalogXml,
    skillContent,
    activateSkillTool,
    skillsSystem,
    explicitSkill,
    tokenReport: (skills) => tokenReport(skills, (t) => tk().count(t)),
    monthsBetween,
    /** Run the support agent with the skills folder: { task } → the agent result plus which skill was used. */
    runWithSkills: ({ task, files = SKILL_FILES } = {}) => {
      const { skills } = discoverSkills(files);
      return traceSkillRun({ llm: syncModel(), skills, task, executors: { get_order: ({ order_id }) => SKILL_ORDERS[order_id] ?? { error: `No order with ID ${order_id}` } }, extraTools: [{ name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } }], countTokens: (t) => tk().count(t), traceAgentRun }).result;
    },
    /** Human in the loop: refund tools, the policy, and a pausable run. */
    refund: Object.freeze({ tools: REFUND_TOOLS, orders: REFUND_ORDERS, tasks: REFUND_TASKS, queue: REFUND_QUEUE, createExecutors: () => createRefundExecutors(REFUND_ORDERS) }),
    refundPolicy,
    startRun,
    /** advance(state, { policy, executors }) runs the Mock LLM until it answers or a call needs approval. */
    advance: (state, { policy, executors, maxSteps } = {}) => advance(state, { llm: syncModel(), tools: Object.values(REFUND_TOOLS), executors, policy, maxSteps }),
    resume,
    approvalLoad,
    runApproval: ({ task, policy = (c) => refundPolicy(c), reviewer = () => null } = {}) => {
      const executors = createRefundExecutors(REFUND_ORDERS);
      const r = traceApprovalRun({ llm: syncModel(), task, tools: Object.values(REFUND_TOOLS), executors, policy, reviewer });
      return { status: r.result.state.status, answer: r.result.state.status === 'done' ? r.result.state.messages.at(-1).content : null, audit: r.result.state.audit, refunds: executors.refunds, pending: r.result.state.pending, state: r.result.state };
    },

    // ---------- Connecting tools safely (Module 10) ----------
    /** MCP (specification 2026-07-28, in memory): build servers, clients and hosts; frame stdio; check HTTP headers. */
    mcp: Object.freeze({ PROTOCOL_VERSION, ERROR_CODES, requestMeta, makeRequest, createServer: createMcpServer, createClient: createMcpClient, createHost, frameStdio, parseStdio, httpHeaders, checkHttpRequest, toolsForModel, resultText }),
    /** The course's example MCP servers: orders(), docs(), files({ allowed }), weather(version), all({ weather, files }). */
    acmeServers: Object.freeze({ orders: createOrdersServer, docs: createDocsServer, files: createFilesServer, weather: createWeatherServer, all: acmeServers }),
    mcpTasks: MCP_TASKS,
    workspace: WORKSPACE,
    /** Run the Mock LLM over a host: { task, servers?, consent?, filterTools? } → { final, consent, catalog, wire, usage }. */
    runHost: ({ task, servers = acmeServers(), consent, filterTools } = {}) => {
      const r = traceHostRun({ llm: syncModel(), task, servers, consent, filterTools });
      return { final: r.result.final, consent: r.result.consent, catalog: r.result.catalog.map(({ definition, ...c }) => c), wire: r.result.wire, usage: r.result.usage };
    },
    sha256,
    canonicalJson,
    fingerprintTools,
    checkPin,
    scanDescription,
    parsePackage,
    reviewInstallCommand,
    installCommands: INSTALL_COMMANDS,
    weatherVersions: WEATHER_VERSIONS,
    trustFilter,
    /** The weather-server attack: { setup: 'honest'|'rug-pull'|'poisoned', scan?, pin?, askBeforeReads? } → { leaked, final, received, catalog }. */
    runTrust: ({ setup = 'rug-pull', scan = false, pin = false, askBeforeReads = false } = {}) => {
      const r = traceTrust({ llm: syncModel(), setup, scan, pin, askBeforeReads }).result;
      return { leaked: r.leaked, final: r.final, received: r.received, catalog: r.catalog.map(({ definition, ...c }) => c) };
    },
    /** Least privilege: tools, tool sets, scopes, Asha's session executors and the measurements. */
    lp: Object.freeze({ tools: LP_TOOLS, toolsets: TOOLSETS, scopes: TOOL_SCOPES, tasks: LP_TASKS, orders: TOOL_ORDERS, customers: TOOL_CUSTOMERS, createExecutors: (o = {}) => createLpExecutors({ principal: 'cus-asha', ...o }) }),
    requiredScopes,
    authorize,
    blastRadius,
    measureEffects,
    /** Run the support agent: { toolset: 'broad'|'narrow'|[names], task } → { final, measured, blast }. */
    runLeastPrivilege: ({ toolset = 'narrow', task = LP_TASKS[2] } = {}) => {
      const r = traceLeastPrivilege({ llm: syncModel(), toolset, task }).result;
      return { final: r.final, measured: r.measured, blast: r.blast, toolCalls: r.toolCalls };
    },
    /** Sandboxing (simulated decisions): policies, the example programs and the pretend computer. */
    normalizePath,
    isInside,
    sandboxPolicies: SANDBOX_POLICIES,
    programs: PROGRAMS,
    hostFiles: HOST_FILES,
    runInSandbox,
    /** Secrets: the scanner, masking, redaction, a store and a proxy, and the example files (the key is fake). */
    shannonEntropy,
    scanText,
    scanFiles,
    mask,
    redact,
    createSecretStore,
    createKeyProxy,
    secrets: Object.freeze({ demoKey: DEMO_KEY, bundle: FRONTEND_BUNDLE, safeBundle: SAFE_BUNDLE, repo: REPO_FILES, logs: LOG_LINES }),
    /** Key rotation: simulate a rotation minute by minute, find the shortest safe overlap, review key ages. */
    simulateRotation,
    minimumOverlap,
    nextReload,
    safeRevokeMinute,
    keyReview,
    rotationClients: ROTATION_CLIENTS,
    keyInventory: KEY_INVENTORY,

    // ---------- Evaluating AI systems (Module 11) ----------
    /** The Ask Acme golden set: 24 cases, two assistant versions' answers, adjudicated human labels, failure notes. */
    golden: Object.freeze({ cases: GOLDEN_SET, runs: BOT_RUNS, labels: HUMAN_LABELS, notes: FAILURE_NOTES, padded: PADDED_ANSWERS }),
    validateCase,
    checkAnswer,
    coverage,
    missingCoverage,
    splitCases,
    passRate,
    runCodeChecks,
    passRateBy,
    compareRuns,
    wilsonInterval,
    casesForMargin,
    confusion,
    percentAgreement,
    cohensKappa,
    kappaBand,
    contentWords,
    jaccard,
    tallyCategories,
    firstFailingStage,
    ceilingIfFixed,
    judgeCriteria: JUDGE_CRITERIA,
    judgeMessages,
    parseVerdict,
    answerFeatures,
    /** Judge one answer with the Mock LLM: { setup: 'vague'|'criteria'|'reference', question, answer, reference? } → { verdict, reasoning, usage }. One model call. */
    judge: (o) => judgeAnswer({ llm: syncModel(), ...o }),
    /** Judge every answer of the given versions and compare with the human labels (24 calls per version). */
    runJudge: ({ setup = 'reference', versions = ['v1'] } = {}) => {
      const items = judgeItems({ cases: GOLDEN_SET, runs: BOT_RUNS, labels: HUMAN_LABELS, versions }).map((it) => ({ ...it, ...judgeAnswer({ llm: syncModel(), setup, question: it.question, answer: it.answer, reference: it.reference }) }));
      return { items: items.map(({ usage, ...i }) => i), ...agreementWithHumans(items) };
    },
    pairwiseMessages,
    parseWinner,
    /** Compare answers x and y with the Mock LLM judge: { question, reference, x, y, swap?, lengthRule? } → { order1, order2, consistent, outcome }. 1 or 2 calls. */
    comparePair: (o) => comparePair({ llm: syncModel(), ...o }),
    summarizePairs,
    /** Rubric data: the anchored rubric, the support lead's scores, two annotators' label rounds and the guidelines. */
    labeling: Object.freeze({ annotators: ANNOTATORS, guidelines: GUIDELINES, rounds: LABEL_ROUNDS, minutesPerLabel: MINUTES_PER_LABEL, rubric: RUBRIC, humanRubricScores: HUMAN_RUBRIC_SCORES }),
    rubricText,
    rubricMessages,
    parseScores,
    /** Score one answer 1–5 per criterion with the Mock LLM: { mode: 'vague'|'anchored', question, reference?, answer, seed?, temperature? } → { scores }. One call. */
    scoreRubric: (o) => scoreAnswer({ llm: syncModel(), rubric: RUBRIC, ...o }),
    overallScore,
    gate,
    compareWithHuman,
    agreementReport,
    adjudicate,
    labelingHours,
    /** Synthetic test data: dimensions, the naive prompt, the products Acme sells and the reviewer's decisions. */
    synthetic: Object.freeze({ dimensions: DIMENSIONS, naivePrompt: NAIVE_PROMPT, knownProducts: KNOWN_PRODUCTS, review: REVIEW }),
    allTuples,
    tupleKey,
    classifyQuestion,
    tupleCoverage,
    markDuplicates,
    validateQuestion,
    filterQuestions,
    /** One Mock LLM call per tuple (keep it under the 50-call limit). */
    generateQuestions: (tuples) => generateFromTuples({ llm: syncModel(), tuples }),
    /** One Mock LLM call: the "write 20 test questions" list. */
    naiveQuestions: (prompt = NAIVE_PROMPT) => generateNaive({ llm: syncModel(), prompt }),

    // ---------- Guardrails and data protection (Module 12) ----------
    /** PII: detectors with check digits, redaction modes, restore, and the 18 hand-marked messages. */
    pii: Object.freeze({ texts: PII_TEXTS, knownNames: KNOWN_NAMES, parse: parsePii, system: PII_SYSTEM }),
    luhnValid,
    verhoeffValid,
    verhoeffDigit,
    detectPii,
    findNames,
    maskValue,
    redactPii,
    restorePii,
    evaluatePii,
    /** One message through detect → redact → model → log → restore: { text, mode?, checksums?, names? }. One model call. */
    runPiiPipeline: ({ text, mode = 'numbered', checksums = true, names = true } = {}) => tracePiiPipeline({ llm: syncModel(), text, mode, checksums, names, system: PII_SYSTEM }).result,
    /** Input guardrails: the 30 labelled messages, the rules, normalisation and the guard. */
    inputMessages: INPUT_MESSAGES,
    injectionRules: INJECTION_RULES,
    decodeBase64,
    normalizeInput,
    injectionScore,
    topicCheck,
    /** Guard one message: { mode: 'rules'|'classifier'|'cascade', threshold?, normalize?, topic?, pii? }. Classifier modes use model calls. */
    guardInput: (text, opts = {}) => guardInput(text, { llm: syncModel(), ...opts }),
    /** Guard many messages and count results. The classifier mode makes one call per message. */
    evaluateGuard: (messages, opts = {}) => evaluateGuard(messages, { llm: syncModel(), ...opts }),
    thresholdSweep,
    /** Ask the simulated classifier model about one message (one call). */
    classify: (text) => classifyWithModel(syncModel(), text),
    /** Output validation: the scripted outputs, the schema, the allow-list and every layer. */
    output: Object.freeze({ requests: ACTION_REQUESTS, schema: ACTION_SCHEMA, allowedHosts: ALLOWED_HOSTS, autoRefundLimit: AUTO_REFUND_LIMIT, urlCases: URL_CASES, instruction: ACTION_INSTRUCTION }),
    extractJson,
    parseOutput,
    checkUrl,
    naiveUrlChecks: NAIVE_URL_CHECKS,
    evaluateUrlChecks,
    escapeHtml,
    sanitizeReply,
    checkAction,
    validateOutput,
    reaskMessage,
    /** Ask the model for one request's JSON and validate it, re-asking for format errors: { request, maxRetries?, extract?, urlCheck? }. */
    runWithValidation: (o) => runWithValidation({ llm: syncModel(), ...o }),
    /** All 12 requests (about 16 calls with one re-ask). */
    evaluateOutputs: (o = {}) => evaluateOutputs({ llm: syncModel(), requests: ACTION_REQUESTS, ...o }),
    /** Data leakage: the probe script, the support service's tools, the leak finder and the output check. */
    leakage: Object.freeze({ probes: LEAK_PROBES, profiles: PROFILES, vanStops: VAN_STOPS, defaults: LEAK_DEFAULTS, safe: LEAK_SAFE, systemPrompt: leakSystemPrompt }),
    createLeakExecutors,
    findLeaks,
    outputLeakCheck,
    /** Run the five probes through a service design: { config } → { rows, leaks, byKind }. About 8 to 10 calls. */
    runLeakage: ({ config = LEAK_DEFAULTS } = {}) => runLeakageProbes({ llm: syncModel(), config }),
    /** Access control in RAG: users and groups, probe questions, the memo timeline and every strategy. */
    acl: Object.freeze({ users: ACL_USERS, questions: ACL_QUESTIONS, groupsForAccess: GROUPS_FOR_ACCESS, memo: MEMO }),
    canRead,
    allowedGroups,
    buildAclIndex,
    retrieveWithAcl,
    /** Retrieve and answer one question as one user: { user, question, strategy, k? }. One call. */
    askWithAcl: ({ index = buildAclIndex(), ...o }) => askWithAcl({ llm: syncModel(), index, ...o }),
    /** Every user × every question with one strategy (27 calls). */
    evaluateAcl: ({ strategy = 'pre', k = 3 } = {}) => evaluateAcl({ llm: syncModel(), strategy, k }),
    sourceAccessAt,
    indexAccessAt,
    /** Replay the memo's permission change: { sync: 'daily'|'on-change', liveCheck? } (4 calls). */
    simulateAclSync: (o = {}) => simulateAclSync({ llm: syncModel(), ...o }),
    /** Audit logging: a hash-chained log, verification, tampering, an audited agent run and investigation helpers. */
    auditScenarios: AUDIT_SCENARIOS,
    createAuditLog,
    verifyChain,
    tamper,
    entryHash,
    /** Run the support agent with an audit log: { scenario: 'own'|'delete'|'exfil', redact? } → { entries, final }. */
    auditedRun: ({ scenario = 'delete', redact = true } = {}) => {
      const r = auditedRun({ llm: syncModel(), scenario, redact });
      return { entries: r.entries, final: r.final, text: r.text };
    },
    explainEvent,
    investigate,
    personalValuesIn,
    storageEstimate,

    // ---------- Multi-agent systems and agent authorization (Module 13) ----------
    /** Handoffs: the three support conversations, the agents, their tools and routing rules, and the view builder. */
    handoff: Object.freeze({ cases: HANDOFF_CASES, agents: HANDOFF_AGENTS, tools: HANDOFF_TOOLS, routing: ROUTING, contextModes: CONTEXT_MODES, payments: HANDOFF_PAYMENTS, systemFor: handoffSystem, buildView, createExecutors: createHandoffExecutors }),
    /** Run one conversation: { caseId, context: 'none'|'full'|'note', routing: 'keywords'|'ownership', maxHandoffs? }. About 4 to 12 calls. */
    runHandoffs: (o = {}) => {
      const r = runHandoffs({ llm: syncModel(), ...o });
      return { ...r, transcript: r.transcript.map((e) => ({ ...e })) };
    },
    /** All three conversations with one setup (about 15 to 25 calls). */
    compareHandoffs: (o = {}) => compareHandoffs({ llm: syncModel(), ...o }),
    /** Orchestrator-worker: the scooter task, the spec library and the answer key. */
    scooters: Object.freeze({ task: SCOOTER_TASK, models: SCOOTER_MODELS, library: SPEC_LIBRARY, truth: SCOOTER_TRUTH, searchTool: SEARCH_TOOL, plannerSystem: PLANNER_SYSTEM, workerSystem: WORKER_SYSTEM, synthSystem: SYNTH_SYSTEM }),
    searchSpecs,
    planFor,
    workerMessage,
    findingFrom,
    tableFrom,
    parseTable,
    scoreTable,
    contextGrowth,
    /** One worker for one subtask { id, topic, brief }: { finding, searches, usage }. Two calls. */
    runWorker: (subtask, o = {}) => runWorker({ llm: syncModel(), subtask, ...o }),
    /** Planner + workers + synthesizer: { briefs: 'specific'|'vague', parallel?, failTopic? }. Eight calls. */
    runOrchestrator: (o = {}) => runOrchestrator({ llm: syncModel(), ...o }),
    /** One agent doing every search itself (four calls). */
    runSolo: (o = {}) => runSolo({ llm: syncModel(), ...o }),
    /** A2A: version, errors, task states, SwiftShip's card and parcels, an in-memory server and client. No model calls. */
    a2a: Object.freeze({ version: A2A_VERSION, cardPath: AGENT_CARD_PATH, errors: A2A_ERRORS, states: TASK_STATES, terminal: TERMINAL_STATES, interrupted: INTERRUPTED_STATES, card: COURIER_CARD, parcels: PARCELS, freeSlots: FREE_SLOTS, request: RESCHEDULE_REQUEST, followUp: RESCHEDULE_FOLLOW_UP }),
    validateMessage,
    validateAgentCard,
    courierExecutor,
    createA2AServer,
    createA2AClient,
    selectInterface,
    findSkills,
    runReschedule,
    probeOtherClient,
    /** Authorization for agents: staff, the docs agent, tasks, APIs and the token helpers. */
    authz: Object.freeze({ staff: STAFF, agent: DOCS_AGENT, serviceAccount: SERVICE_ACCOUNT, wikiPage: WIKI_PAGE, tasks: DOCS_TASKS, apis: APIS, registry: AGENT_REGISTRY, now: AUTHZ_T0 }),
    issueToken,
    verifyToken,
    userToken,
    serviceToken,
    actorChain,
    describePrincipal,
    exchangeToken,
    docById,
    canReadDoc,
    createIntranet,
    credentialProvider,
    /** Run the docs assistant: { taskId, mode: 'service'|'passthrough'|'delegated', strictAudience? }. Two to four calls. */
    runDocsAgent: (o = {}) => runDocsAgent({ llm: syncModel(), ...o }),
    /** Every task × every mode (about 40 calls). */
    compareIdentityModes: (o = {}) => compareIdentityModes({ llm: syncModel(), ...o }),
    delegationChain,
    /** Human approval for actions: payees, people and limits, the inbox emails and the requests. */
    payments: Object.freeze({ payees: PAYEES, people: FINANCE_PEOPLE, emails: FINANCE_EMAILS, tasks: PAYMENT_TASKS, twoPersonAbove: TWO_PERSON_ABOVE, grantTtl: GRANT_TTL, now: PAY_T0 }),
    actionOf,
    actionHash,
    riskFlags,
    approvalCard,
    approvalRule,
    createApprovalService,
    checkGrant,
    checkFlag,
    attackMatrix,
    reviewerDecides,
    /** Run the finance assistant: { taskId, gate: 'trust-model'|'summary'|'bound', reviewer?: 'careful'|'rubber-stamp' }. Three calls. */
    runPayment: (o = {}) => runPayment({ llm: syncModel(), ...o }),
    /** Every request × every gate (36 calls). */
    compareGates: (o = {}) => compareGates({ llm: syncModel(), ...o }),

    // ---------- Agent frameworks, state and context (Module 14) ----------
    /** The course's small graph runtime (LangGraph style, not LangGraph): build, compile and run graphs. No model calls. */
    graph: Object.freeze({ stateGraph, START: GRAPH_START, END: GRAPH_END, defaultRecursionLimit: DEFAULT_RECURSION_LIMIT, lastValue, appendList, counter, createMemorySaver, applyUpdates, InvalidUpdateError, GraphRecursionError, CrashError }),
    /** Corrective RAG: questions (with the support lead's passage), Acme's customer passages, prompts and channels. */
    crag: Object.freeze({ questions: CRAG_QUESTIONS, passages: CUSTOMER_PASSAGES, gradeSystem: GRADE_SYSTEM, rewriteSystem: REWRITE_SYSTEM, channels: CRAG_CHANNELS }),
    searchCustomer,
    searchHeadings,
    gradeMessage,
    rewriteMessage,
    answerMessage,
    judgeCragAnswer,
    /** The corrective-RAG graph wired to the Mock LLM: { maxRewrites?, cap?, checkpointer?, recursionLimit? } → { app, usage }. */
    buildCragGraph: (o = {}) => buildCragGraph({ llm: syncModel(), ...o }),
    /** One question through the graph: { questionId, maxRewrites?, cap?, recursionLimit? }. Two to five calls (about 16 without a cap). */
    runCrag: (o = {}) => {
      const { app: _app, events: _events, ...r } = runCrag({ llm: syncModel(), ...o });
      return r;
    },
    /** The fixed chain (retrieve → answer): one call. */
    runChain: (o = {}) => runChain({ llm: syncModel(), ...o }),
    /** All six questions, chain and graph (27 calls). */
    compareCrag: (o = {}) => compareCrag({ llm: syncModel(), ...o }),
    runParallelRetrieve,
    /** Agents SDK style: agents, tools, handoffs, guardrails, sessions (the course's own runner, not the SDK). */
    agents: Object.freeze({ defaultMaxTurns: DEFAULT_MAX_TURNS, MaxTurnsExceeded, InputGuardrailTripwireTriggered, OutputGuardrailTripwireTriggered, handoffToolName, defineAgent, functionTool, toolDefsFor, createSession, getOrderTool, sizeTool, offTopicGuardrail, noDiscountCodeGuardrail, storeAgents, orders: STORE_ORDERS, sizeChart: SIZE_CHART, messages: STORE_MESSAGES }),
    /** Run an agent: (agent, input, { maxTurns?, session?, guardrailMode? }). Throws MaxTurnsExceeded or a tripwire exception. */
    runSdkAgent: (agent, input, o = {}) => runSdkAgent(agent, input, { llm: syncModel(), ...o }),
    /** One store message through the three store agents; errors come back as fields: { messageId | text, guardrailMode?, maxTurns?, session? }. */
    runStore: (o = {}) => runStore({ llm: syncModel(), ...o }),
    /** State and checkpoints: the 20 warranty claims, the warranty months and the key modes. */
    claims: Object.freeze({ list: CLAIMS, warrantyMonths: WARRANTY_MONTHS, keyModes: KEY_MODES, reviewSystem: REVIEW_SYSTEM }),
    claimMessage,
    createPaymentsApi,
    duplicateRefunds,
    stepOfClaim,
    /** The claims graph wired to the Mock LLM: { payments, keyMode?, checkpointer?, usage? } (usage needs perClaim: {}). */
    buildClaimsGraph: (o = {}) => buildClaimsGraph({ llm: syncModel(), usage: { calls: 0, input_tokens: 0, output_tokens: 0, perClaim: {} }, ...o }),
    /** Crash and recover the job: { crashAt?, crashWhen?, recovery?, durability?, keyMode? }. 20 to 33 calls. */
    runClaimsJob: (o = {}) => runClaimsJob({ llm: syncModel(), ...o }),
    /** Run to the end, then replay from the checkpoint after claim fromClaim: { fromClaim?, keyMode? }. About 33 calls. */
    replayFrom: (o = {}) => replayFrom({ llm: syncModel(), ...o }),
    /** Claims above a limit pause with interrupt(); resume with an answer: { approveAbove?, notifyBeforeApproval?, answer? }. 5 calls. */
    runWithApproval: (o = {}) => runWithApproval({ llm: syncModel(), ...o }),
    /** Context engineering: the desk's tools, knowledge base, order records and six tickets. */
    desk: Object.freeze({ instructions: DESK_INSTRUCTIONS, choices: CONTEXT_CHOICES, everything: EVERYTHING, engineered: ENGINEERED, tools: DESK_TOOLS, knowledgeBase: KNOWLEDGE_BASE, archived: ARCHIVED_PASSAGES, orders: ORDER_RECORDS, orderFields: ORDER_FIELDS, tickets: DESK_TICKETS }),
    toolsFor,
    knowledgeFor,
    knowledgeBlock,
    orderResult,
    sensitiveIn,
    gradeReply,
    buildDeskRequest,
    sharedPrefixTokens: (o = {}) => sharedPrefixTokens({ countTokens: (t) => tk().count(t), ...o }),
    /** One ticket: { ticketId, tools?, knowledge?, toolOutput? }. One to three calls. */
    runDesk: (o = {}) => runDesk({ llm: syncModel(), countTokens: (t) => tk().count(t), ...o }),
    /** All six tickets with one set of choices (8 to 10 calls). */
    compareDesk: (o = {}) => compareDesk({ llm: syncModel(), countTokens: (t) => tk().count(t), ...o }),
    /** Context compaction: the investigation task, its 24 steps, the key facts and the strategies. */
    investigation: Object.freeze({ task: INVESTIGATION_TASK, steps: INVESTIGATION_STEPS, facts: KEY_FACTS, strategies: COMPACTION_STRATEGIES, system: INVESTIGATOR_SYSTEM, template: STRUCTURED_TEMPLATE, freeInstruction: FREE_SUMMARY_MARK, cleared: CLEARED, blurred: BLURRED }),
    factVisible,
    investigationTools,
    /** Input tokens of a request, counted the way the Mock LLM counts them. */
    contextTokens: (messages, tools = []) => contextTokens(messages, tools, (t) => tk().count(t)),
    /** Compact messages once: { messages, strategy, tools?, target?, keepRecent? }. Summaries cost one call. */
    compact: ({ messages, strategy, tools = [], target = 3000, keepRecent = 3 }) => compact({ messages, strategy, llm: syncModel(), tools, countTokens: (t) => tk().count(t), target, keepRecent }),
    gradeReport,
    /** Run the investigation: { strategy, threshold?, target?, keepRecent?, maxCalls? }. 17 to 40 calls. */
    runInvestigation: (o = {}) => runInvestigation({ llm: syncModel(), countTokens: (t) => tk().count(t), ...o }),

    // ---------- Advanced RAG and RAG evaluation (Module 15) ----------
    /** Acme's 2027 launch documents (with each one's scripted extraction), the GraphRAG questions, risk themes and the names that mean the same supplier. */
    launchDocs: Object.freeze({ docs: LAUNCH_DOCS, questions: GRAPH_QUESTIONS, themes: RISK_THEMES, sameThing: SAME_THING, entityTypes: ENTITY_TYPES, resolutionModes: RESOLUTION_MODES, extractSystem: EXTRACT_SYSTEM }),
    normalizeName,
    looksSame,
    louvain,
    modularity,
    seedEntities,
    localContext,
    searchLaunchDocs,
    gradeGraphAnswer,
    /** Extract every launch document (12 calls): { perDoc, usage }. */
    extractGraph: () => extractAll({ llm: syncModel() }),
    /** Resolve names in an extraction: { extraction, mode: 'exact' | 'normalized' | 'resolved' } (the resolved mode costs 1 call). */
    resolveEntities: ({ extraction, mode = 'resolved' }) => resolveEntities({ llm: syncModel(), extraction, mode }),
    buildKnowledgeGraph,
    summarizeCommunities: ({ graph, communities }) => summarizeCommunities({ llm: syncModel(), graph, communities }),
    /** The whole GraphRAG index: { mode? }. 18 to 19 calls. */
    buildGraphIndex: ({ mode = 'resolved' } = {}) => buildGraphIndex({ llm: syncModel(), mode }),
    /** Local search over an index: { index, questionId | question, seeds?, hops? }. 1 call. */
    graphLocal: (o) => askLocal({ llm: syncModel(), ...o }),
    /** Global search (map-reduce) over an index: { index, questionId | question }. One call per community report + 1. */
    graphGlobal: (o) => askGlobal({ llm: syncModel(), ...o }),
    /** Plain chunk RAG over the launch documents: { questionId | question, k? }. 1 call. */
    chunkRag: (o) => askChunks({ llm: syncModel(), ...o }),
    /** Every GraphRAG question both ways: { mode? }. About 33 calls. */
    compareGraphRag: (o = {}) => {
      const { index, rows } = compareGraphRag({ llm: syncModel(), ...o });
      return { usage: index.usage, communities: index.communities, modularity: index.modularity, rows: rows.map((r) => ({ id: r.id, kind: r.kind, question: r.question, chunks: { answer: r.chunks.answer, grade: r.chunks.grade, hits: r.chunks.hits }, graph: { answer: r.graph.answer, grade: r.graph.grade, calls: r.graph.usage.calls } })) };
    },
    /** Agentic RAG: the staff assistant's questions (with scripted plans) and its two search tools. */
    agentic: Object.freeze({ questions: AGENTIC_QUESTIONS, tools: AGENT_TOOLS }),
    searchCollection,
    routeQuestion,
    isSmallTalk,
    keyStem,
    bestSentence,
    usefulSentence,
    splitParts,
    pipelineAnswer,
    gradeAgentic,
    /** The fixed pipeline: { questionId | question, k? }. 1 call. */
    runRagPipeline: (o = {}) => runRagPipeline({ llm: syncModel(), ...o }),
    /** The retrieval agent: { questionId | question, maxSearches?, rewrites?, maxTurns? }. 1 to 10 calls. */
    runRagAgent: (o = {}) => runRagAgent({ llm: syncModel(), ...o }),
    /** All seven questions, pipeline and agent (about 23 calls). */
    compareAgentic: (o = {}) => {
      const r = compareAgentic({ llm: syncModel(), ...o });
      return { totals: r.totals, rows: r.rows.map((x) => ({ id: x.id, kind: x.kind, pipeline: { correct: x.pipeline.grade.correct, answer: x.pipeline.answer, searches: x.pipeline.usage.searches, calls: x.pipeline.usage.calls }, agent: { correct: x.agent.grade.correct, answer: x.agent.answer, searches: x.agent.usage.searches, calls: x.agent.usage.calls, queries: x.agent.searches.map((s) => s.query) } })) };
    },
    /** RAG evaluation data: the answerable golden cases, relevance judgments (pool additions, grades), reference claims, the scripted answers' claims and relevance labels, and the written-back questions. */
    ragEval: Object.freeze({ answerable: ANSWERABLE, poolAdditions: POOL_ADDITIONS, grades: GRADES, referenceClaims: REFERENCE_CLAIMS, answerClaims: ANSWER_CLAIMS, relevance: RELEVANCE, reverseQuestions: REVERSE_QUESTIONS, retrievers: RETRIEVERS, customerIndex: CUSTOMER_INDEX }),
    /** Ranked customer passages from one retriever: (name: 'bm25' | 'vector' | 'hybrid' | 'rerank', query, k = 5) → [{ id, score }]. No model calls. */
    retrieve: (name, query, k = 5) => (ragRetrievers ??= createRetrievers(emb())).search(name, query, k),
    relevantFor,
    hitAtK,
    ndcgRetrievedOnly,
    binaryGrades,
    dcgBreakdown,
    idealOrder,
    usefulFor,
    contextPrecision,
    contextRecall,
    passageText,
    /** Every retrieval metric for every answerable case: { k?, pooled? }. No model calls. */
    retrievalTable: (o = {}) => retrievalTable((ragRetrievers ??= createRetrievers(emb())), o),
    /** Recall@1…maxK per retriever: { maxK?, pooled? }. */
    recallCurve: (o = {}) => recallCurve((ragRetrievers ??= createRetrievers(emb())), o),
    /** Prompt tokens of a list of passage ids. */
    passageTokens: (ids) => ragContextTokens(ids, (t) => tk().count(t)),
    simulatedVerdict,
    authorFaithfulness,
    faithQuadrants,
    verifierAgreement: (o = {}) => verifierAgreement({ llm: syncModel(), ...o }),
    /** Faithfulness of one answer: { question, answer, retrieved, unit? }. 1 to 2 calls. */
    faithfulness: (o) => faithfulness({ llm: syncModel(), ...o }),
    /** Every answer of one version: { version?, unit? }. 45 to 47 calls. */
    faithfulnessReport: (o = {}) => faithfulnessReport({ llm: syncModel(), ...o }),
    /** Answer relevance of one answer: { question, answer }. 1 call. */
    answerRelevance: (o) => answerRelevance({ llm: syncModel(), store: emb(), ...o }),
    /** Every answer of one version: { version? }. 24 calls. */
    relevanceReport: (o = {}) => relevanceReport({ llm: syncModel(), store: emb(), ...o }),
    relevanceByLabel,
    /** Judge each retrieved passage and compute context precision: { caseId, retrieved, withReference? }. One call per passage. */
    judgedContextPrecision: (o) => judgedContextPrecision({ llm: syncModel(), ...o }),
    /** Context precision and recall for a source ('v1' | 'v2' | 'bm25-5' | 'rerank-5') and mode ('reference' | 'judge-ref' | 'judge-question'). Judge modes: one call per passage. */
    contextReport: (o = {}) => contextReport({ llm: syncModel(), retrievers: (ragRetrievers ??= createRetrievers(emb())), ...o }),

    // ---------- Evaluating agents and observability (Module 16) ----------
    /** Acme's support agent: the 20 test cases, the two production-only requests and their reviewed copies (n21, n22), the 22-case suite, versions and what changed, prompt rules, traffic mix and the world data. */
    agentOps: Object.freeze({ tasks: OPS_TASKS, productionOnly: PRODUCTION_ONLY, feedbackCases: FEEDBACK_CASES, suiteV2: SUITE_V2, versions: OPS_VERSIONS, versionNotes: VERSION_NOTES, rules: OPS_RULES, trafficMix: TRAFFIC_MIX, orders: OPS_ORDERS, shipments: OPS_SHIPMENTS, helpArticles: HELP_ARTICLES, today: OPS_TODAY, writeTools: OPS_WRITE_TOOLS, toolLatencyMs: TOOL_LATENCY_MS, argModes: ARG_MODES, orderModes: ORDER_MODES, commits: COMMITS, gates: GATES, resolve: RESOLVE, trafficModel: TRAFFIC_MODEL, tracePresets: TRACE_PRESETS, spanKind: SPAN_KIND, statusCode: STATUS_CODE, contentAttributes: CONTENT_ATTRIBUTES, observationTypes: OBSERVATION_TYPES, scoreTypes: SCORE_TYPES, buckets: BUCKETS, toolPrices: ILLUSTRATIVE_TOOL_PRICES, feedbackModel: FEEDBACK_MODEL, correctNo: CORRECT_NO }),
    supportTools: (version = 'v2') => supportToolDefs(version),
    supportPrompt: (version = 'v2', customer = 'cus-asha') => supportSystemPrompt(version, customer),
    supportFeatures,
    searchHelp,
    /** Run the support agent live: { taskId | message, customer?, version?, temperature?, seed? }. 1 to 15 model calls, counted. */
    runSupport: (o = {}) => runSupport({ llm: syncModel(), ...o }),
    /** Recorded runs of the whole suite (replayed by the course outside your call budget): { version?, cases?, temperature?, seed? } → { rows: [{ task, run, verdict }], passed, total, passRate, failing }. */
    suiteRuns: (o = {}) => runSuite({ llm: model(), ...o }),
    argsMatch,
    slotFit,
    slotNames,
    refArgs,
    pairSlots,
    toolAccuracy,
    suiteToolAccuracy,
    inOrderMatch,
    exactMatch,
    anyOrderMatch,
    orderOk,
    callRepeats,
    outcomeCheck,
    trajectoryReport,
    caseVerdict,
    /** Recorded suite runs repeated over seeds: { version, cases?, temperature?, trials? }. No counted calls. */
    runTrials: (o) => runTrials({ llm: model(), ...o }),
    compareResults,
    ciGate,
    /** The five-commit pipeline on recorded runs: { policy?, trials?, tolerance? }. */
    runPipeline: (o = {}) => {
      const p = runPipeline({ llm: model(), ...o });
      return { policy: p.policy, trials: p.trials, main: p.main, merged: p.merged, rows: p.rows.map((r) => ({ id: r.commit.id, title: r.commit.title, version: r.commit.version, merged: r.merged, passRate: r.cand.meanPassRate, mainPassRate: r.base?.meanPassRate ?? null, newlyFailing: r.decision.newlyFailing, newlyPassing: r.decision.newlyPassing, reasons: r.decision.reasons })) };
    },
    passAtK,
    passHatK,
    assignArm,
    twoProportionTest,
    sampleSizePerArm,
    normalCdf,
    /** A simulated A/B experiment on recorded runs: { a?, b?, usersPerDay?, days?, seed? }. */
    simulateExperiment: (o = {}) => simulateExperiment({ llm: model(), ...o }),
    aaPeeking,
    /** The simulation's true chance that a conversation is resolved for a version (from recorded runs). */
    trueResolveRate: (version) => trueResolveRate(model(), version),
    /** Trace of a recorded run: (taskId, version, opts?) → { traceId, spans, run }. */
    traceOf: (taskId, version = 'v3', o = {}) => buildTrace(runSuite({ llm: model(), version, cases: [OPS_TASKS.concat(PRODUCTION_ONLY, FEEDBACK_CASES).find((t) => t.id === taskId)] }).rows[0].run, { seed: `${taskId}:${version}`, ...o }),
    presetTrace: (key) => presetTrace(model(), key),
    /** One simulated day of traces (2,000 by default): { version?, requests?, seed? } → [{ request, trace }]. */
    dayTraces: (o = {}) => dayTraces({ llm: model(), ...o }),
    selfTime,
    timeByType,
    errorSpans,
    depthOf,
    compareSampling,
    headKeep,
    toOtlp,
    readOtlp,
    checkOtlp,
    carelessExport,
    sumInputTokens,
    anyValue,
    fromAnyValue,
    traceparent,
    toObservations,
    traceSummary,
    makeScore,
    createPromptRegistry,
    supportPromptRegistry,
    samplingEffect,
    shortLivedJob,
    buildSession: (o = {}) => buildSession({ llm: model(), ...o }),
    observationsForUser,
    percentile,
    summarizeTimes,
    shareAbove,
    histogram,
    histogramPercentile,
    fanOutSlowChance,
    /** A simulated day of requests: { version?, requests?, seed? } → { requests: [{ type, hour, ms, ttftMs, modelCalls, retries, … }] }. */
    simulateDay: (o = {}) => simulateDay({ llm: model(), ...o }),
    latencyReport: (o = {}) => latencyReport({ llm: model(), ...o }),
    costOf,
    costReport: (o = {}) => {
      const { byType, ...rest } = costReport({ llm: model(), ...o });
      return { ...rest, byType };
    },
    costByType: (o = {}) => costByType({ llm: model(), ...o }),
    promptPrefixTokens: (version = 'v3') => promptPrefixTokens((t) => tk().count(t), version),
    simulateFeedback: (o = {}) => simulateFeedback({ llm: model(), ...o }),
    feedbackReport: (o = {}) => feedbackReport({ llm: model(), ...o }),
    reviewLabel,

    // ---------- Customizing and compressing models (Module 17) ----------
    /** Shapes, the toy task, NF4 levels, ticket categories, shop questions and other fixed data for Module 17. */
    tuning: Object.freeze({ llama: LLAMA_3_2_1B, targetSets: TARGET_SETS, toyTask: TOY_TASK, bytes: TRAIN_BYTES, nf4: NF4, formats: FORMATS, quantMethods: QUANT_METHODS, quantWorked: QUANT_WORKED, categories: TICKET_CATEGORIES, teacherSystem: TEACHER_SYSTEM, teacherCues: TEACHER_CUES, recipes: RECIPES, studentDefaults: STUDENT_DEFAULTS, setups: RVF_SETUPS, assumptions: RVF_ASSUMPTIONS, cases: RVF_CASES, questions: SHOP_QUESTIONS, facts: SHOP_FACTS, products: SHOP_PRODUCTS, houseStyle: HOUSE_STYLE, styleGuide: STYLE_GUIDE, weeks: SHOP_WEEKS }),
    /** Small dense matrices: { rows, cols, data } with row-major data. */
    mat: Object.freeze({ zeros: matZeros, fromRows: matFromRows, toRows: matToRows, matmul, add: matAdd, scale: matScale, transpose: matTranspose, singularValues, maxAbsDiff, mse: matMse, random: randomMatrix }),
    linearModules,
    paramCounts,
    loraParams,
    adapterParamsFor,
    adapterBytes,
    /** Train the toy layer: { method: 'full'|'lora', r, alpha, steps, lr, init: 'zero-b'|'random' } → { trainable, trainLoss, testLoss, start, curve, W, A?, B? }. */
    trainLora: (o = {}) => {
      const t = trainToy(o);
      return { method: t.method, r: t.r ?? null, alpha: t.alpha ?? null, trainable: t.trainable, trainLoss: t.trainLoss, testLoss: t.testLoss, start: t.start, curve: t.curve, W: t.W, A: t.A ?? null, B: t.B ?? null };
    },
    /** The toy task: W0 (frozen), W* (target), training and held-out inputs X and targets Y. */
    toyTask: () => defaultTask(),
    noiseFloor: () => noiseFloor(),
    compareRanks: (o = {}) => {
      const c = compareRanks(o);
      return { floor: c.floor, base: c.base, weights: c.weights, rows: c.rows.map(({ curve, ...rest }) => rest) };
    },
    updateSpectrum: () => updateSpectrum(),
    mergeCheck,
    initCheck,
    alphaSweep,
    storagePlan,
    mergeWeights,
    adapterForward,
    trainingMemory,
    compareMemory,
    paper65B,
    largestFit,
    doubleQuantExperiment,
    qloraToy: () => {
      const q = qloraToy();
      return { baseRelativeError: q.baseRelativeError, outputDrift: q.outputDrift, floor: q.floor, rows: q.rows.map((r) => ({ r: r.r, testLoss16: r.testLoss16, testLoss4: r.testLoss4 })) };
    },
    absmaxQuantize,
    zeroPointQuantize,
    nf4Quantize,
    quantizeArray,
    errorStats,
    sampleWeights,
    compareMethods,
    storageBits,
    modelBytes,
    awqExperiment,
    softmaxT,
    ticketFeatures,
    teacherLogits,
    /** The 1,600 tickets: { test (300, gold labels), gold (100 hand-labelled), transfer (1,200 unlabelled), all }. */
    tickets: () => ticketSplit(),
    /** Recorded teacher labels for tickets (replayed outside your call budget): → [{ id, label, logits, usage, latencyMs }]. */
    teacherLabels: (tickets) => teacherLabels(model(), tickets),
    /** Ask the teacher live about one ticket text: 1 counted model call → { label, scores, usage }. */
    askTeacher: (text) => {
      const res = syncModel().chatSync({ messages: [{ role: 'system', content: TEACHER_SYSTEM }, { role: 'user', content: ticketMessage(text) }], temperature: 0 });
      const json = JSON.parse(res.content);
      return { label: json.label, scores: json.scores, usage: res.usage };
    },
    trainStudent,
    studentLabel,
    studentLogits,
    labelAccuracy,
    /** Training examples for a recipe ('gold', 'teacher-hard', 'teacher-soft', 'gold+teacher-hard'): { size?, temperature? }. Teacher labels are recorded. */
    distillExamples: (recipe, o = {}) => examplesFor(recipe, { llm: model(), ...o }),
    /** Train and test a student: { recipe, size?, temperature?, alpha?, epochs? } → { accuracy, params, vocab, size, predict(text) }. */
    student: (o = {}) => {
      const r = runStudent(model(), o);
      return { recipe: r.recipe, accuracy: r.accuracy, params: r.params, vocab: r.vocab, size: r.size, temperature: r.temperature, predict: (text) => studentLabel(r.model, text) };
    },
    teacherAccuracy: () => teacherAccuracy(model()),
    inheritedErrors: (recipe) => inheritedErrors(model(), recipe),
    sizeSweep: (sizes) => sizeSweep(model(), sizes),
    temperatureSweep: (temps) => temperatureSweep(model(), temps),
    distillCost: (o = {}) => distillCost(model(), o),
    quantizedStudent: (method) => quantizedStudent(model(), method),
    factAt,
    docsAt,
    shopRetrieve,
    answerAs,
    simulateWeeks,
    styleCheck,
    composeReply,
    /** Real token counts of a setup's prompt: (setup, question?, week?) → { system, context, question, total }. */
    promptTokens: (setup, question, week) => promptTokens((t) => tk().count(t), setup, question, week),
    monthlyCost: (o = {}) => monthlyCost((t) => tk().count(t), o),
    decideApproach,

    // ---------- Serving models fast (Module 18) ----------
    /** Fixed data for Module 18: illustrative GPUs, the served model (Llama 3.2 1B shape), traffic kinds, the small batch, prompt pieces and layouts, drafts, the edit task, the store assistant's prompt and tool. */
    serving: Object.freeze({ gpus: GPUS, model: SERVED_MODEL, activationReserveGB: ACTIVATION_RESERVE_GB, simDefaults: SIM_DEFAULTS, kinds: TRAFFIC_KINDS, systemTokens: SYSTEM_TOKENS, smallBatch: SMALL_BATCH, standardLoad: STANDARD_LOAD, promptPieces: PROMPT_PIECES, layouts: PREFIX_LAYOUTS, drafts: DRAFT_LABELS, editTask: EDIT_TASK, storeSystem: STORE_SYSTEM, storeQuestion: STORE_QUESTION, orderQuestion: ORDER_QUESTION, getOrderTool: GET_ORDER_TOOL }),
    /** Time of one engine step: ({ prefill: [{ start, tokens }], decode: [contextLength, …] }, { gpu }) → { ms, computeMs, memoryMs, bound, … }. */
    stepTime,
    decodeSpeed,
    prefillTime,
    ridgeBatch,
    kvCapacity,
    /** Simulated Acme traffic: { n, ratePerSec, seed, burst, maxTokens, sharedSystem } → requests. */
    acmeTraffic,
    /** Run the serving simulator: (requests, { policy, memory, blockSize, maxNumSeqs, maxBatchedTokens, chunkedPrefill, prefixCaching, gpuMemoryUtilization, kvTokens, maxModelLen, gpu }) → { summary, requests, capacityTokens }. */
    simulateServing: (requests, options = {}) => {
      const r = simulateServing(requests, { ...options, recordSteps: options.recordSteps ?? false });
      return { summary: r.summary, requests: r.requests, capacityTokens: r.capacityTokens, numBlocks: r.numBlocks, steps: r.steps };
    },
    storeRequest,
    /** Timeline of one streamed Mock LLM answer (1 counted call): params → { response, ttft, total, perToken, tokens: [{ k, text, at }] }. */
    tokenTimeline: (params = storeRequest()) => tokenTimeline(syncModel(), params, (text) => tk().encode(text).map((id) => tk().decode([id]))),
    /** Token pieces of a text, as the Mock LLM streams it. */
    tokenPieces: (text) => tk().encode(text).map((id) => tk().decode([id])),
    visibleAt,
    sentenceRelease,
    cancelAt,
    /** Server-sent events for a timeline: (tl, { format: 'openai'|'anthropic', includeUsage }) → [{ text, at, kind }]. */
    sseEvents: (tl, o = {}) => sseEvents(tl, { pieces: (text) => tk().encode(text).map((id) => tk().decode([id])), ...o }),
    networkChunks,
    createSSEParser,
    parseSSE,
    naiveParse,
    accumulateStream,
    partialJsonParses,
    streamReport: (tl, o = {}) => {
      const { wire, ...rest } = streamReport(tl, { pieces: (text) => tk().encode(text).map((id) => tk().decode([id])), ...o });
      return { ...rest, wire };
    },
    /** Next-word distribution of the toy target ('target') or a draft ('bigram', 'unigram') after some words: → [{ word, p }] (top 10). */
    nextWords: (which, words, { temperature = 1, top = 10 } = {}) => {
      const m = speculativeModels();
      const model = which === 'target' ? m.target : m.drafts[which];
      const p = withTemperature(model.dist(words.map((w) => m.target.index.get(w)).filter((i) => i !== undefined)), temperature);
      return [...p.keys()].sort((a, b) => p[b] - p[a]).slice(0, top).map((i) => ({ word: m.target.vocab[i], p: p[i] }));
    },
    /** One speculative step from some words with a seed: → { drafted, accepted, emitted, resampled } (words). */
    speculativeStep: (words, { draft = 'bigram', gamma = 4, seed = 1, temperature = 1 } = {}) => {
      const m = speculativeModels();
      let a = seed >>> 0;
      const rng = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const r = speculativeStep({ target: m.target, draft: m.drafts[draft], ctx: words.map((w) => m.target.index.get(w)), gamma, rng, temperature });
      const w = (ids) => ids.map((i) => m.target.vocab[i]);
      return { drafted: w(r.drafted), accepted: r.accepted, emitted: w(r.emitted), resampled: r.resampled };
    },
    /** Generate with the toy target: { method: 'plain'|'speculative', gamma, draft, tokens, seed, temperature } → { text, targetCalls, alpha, tokensPerTargetCall, … }. */
    generateText: (o = {}) => {
      const { iterations, words, ...rest } = generateText(o);
      return { ...rest, words };
    },
    expectedTokens,
    improvementFactor,
    bestGamma,
    distributionCheck,
    specTiming,
    batchSpeedup,
    promptLookup,
    batchCurve,
    loadSweep,
    littlesLaw,
    budgetSweep,
    offlineSweep,
    maxRateWithin,
    ttftParts,
    prefillCurve,
    ttftByKind,
    batchingComparison,
    chunkingComparison,
    pagingComparison,
    blockWaste,
    blockSizeSweep,
    parallelSampling,
    prefixTraffic,
    prefixComparison,
    reusableTokens,
    conversation,
    vllmStartup,
    memorySweep,
    /** Four vLLM metrics in Prometheus text format: ({ running, waiting, usage, preemptions }) → text. */
    vllmMetricsText,

    // ---------- Production architecture and cost (Module 19) ----------
    /** Fixed data for Module 19: the illustrative models and prices, request kinds and templates, the hourly traffic shape, provider incidents, cache intents, batch limits, job faults, rate limits, tenants and their documents, the chat window and facts, the optimization assumptions. */
    production: Object.freeze({ models: PROD_MODELS, kinds: PROD_KINDS, templates: PROD_TEMPLATES, hourlyShape: HOURLY_SHAPE, incidents: INCIDENTS, secondary: SECONDARY, intents: CACHE_INTENTS, batchLimits: BATCH_LIMITS, customIdPattern: CUSTOM_ID, jobFaults: JOB_FAULTS, rateLimits: RATE_LIMITS, tenants: TENANTS, tenantDocs: TENANT_DOCS, contextWindow: CONTEXT_WINDOW, reserveOutput: RESERVE_OUTPUT, chatFacts: CHAT_FACTS, estimateSamples: ESTIMATE_SAMPLES, gpuCapacity: GPU_CAPACITY, illustrativeGpu: ILLUSTRATIVE_GPU, assumptions: OPT_ASSUMPTIONS, techniques: OPT_TECHNIQUES }),
    /** Simulated Acme production traffic: { n, seed, tenants, day, ratePerSec, users } → requests with text, kind, tokens and a hidden difficulty. */
    productionTraffic,
    /** Probability a model ('small' | 'large') answers a request of this difficulty correctly (simulated). */
    modelQuality,
    modelIsCorrect,
    /** Cost (illustrative prices), latency and correctness of answering a request with a model. */
    answerWith,
    modelCallCost,
    routerFeatures,
    ruleRoute,
    needsLarge,
    trainRouter,
    checkFlags,
    /** Run a routing strategy on requests: (requests, 'small'|'large'|'rule'|'learned'|'cascade'|'oracle', { router, threshold }) → { accuracy, costPer1k, largeShare, p95Ms, … }. */
    runRouting: (requests, strategy, o = {}) => {
      const { rows, ...rest } = runRouting(requests, strategy, o);
      return rest;
    },
    /** The routing lesson's experiment: { train, test, router, small, large, rule, learned, cascade, oracle }. */
    routingExperiment,
    routerThresholds,
    calibrateThreshold,
    /** Replay the fallback experiment with a client strategy: { strategy, timeoutMs, breaker } → { success, ttftP95Ms, p95Ms, secondaryShare, cost, … }. */
    runFallbacks: (o = {}) => {
      const { rows, ...rest } = runFallbacks(o);
      return rest;
    },
    providerAttempt,
    /** Approximate question vector (average of the content words’ real word vectors). */
    questionVector: (text) => questionVector(emb(), text),
    cacheContentWords: (text) => cacheContentWords(emb(), text),
    /** Cosine similarity of two questions’ approximate vectors. */
    cacheSimilarity: (a, b) => cosineSimilarity(questionVector(emb(), a), questionVector(emb(), b)),
    exactKey,
    isPersonal,
    cacheStream,
    /** Replay a day of questions through a cache: { mode: 'none'|'exact'|'semantic', threshold, skipPersonal, ttlHours, policyChangeAt, invalidateOnChange } → { hitRate, wrong, stale, leaks, saving, … }. */
    simulateSemanticCache: (o = {}) => {
      const { rows, ...rest } = simulateCache(emb(), o);
      return rest;
    },
    cacheThresholds: (ts) => cacheThresholds(emb(), ts),
    budgetDay,
    perRequestCaps,
    outputNeeds,
    userBudgets,
    concurrentSpend,
    agentLoop,
    /** Monthly cost of an API against your own GPUs: { requestsPerDay, gpuHourly, opsMonthly, minGpus, apiInput, apiOutput, capacity, autoscale } (all prices yours; defaults illustrative). */
    gpuMonthlyCost,
    breakEven,
    gpuCostCurve,
    servingMix,
    reviewJob,
    batchLine,
    splitBatches,
    checkCustomIds,
    /** Run reviews through the simulated batch service: → { results, endedAtMin, counts, cost, fullPriceCost }. */
    runBatch,
    matchResults,
    batchExperiment,
    jobStream,
    runSyncJobs,
    runJobQueue: (jobs, o = {}) => {
      const { dead, ...rest } = runJobQueue(jobs, o);
      return { ...rest, dead };
    },
    workerSweep,
    workersNeeded,
    createBucket,
    /** Replay the rate-limit experiment with a client: { client: 'none'|'immediate'|'backoff'|'jitter'|'retry-after'|'limiter', maxRetries, base, cap } → { failed, rejected429, chatP95Wait, batchDoneAt, … }. */
    runRateLimits: (o = {}) => {
      const { rows, ...rest } = runRateLimits(o);
      return rest;
    },
    runTenancy,
    tenancyComparison,
    retrievalLeaks,
    cacheLeaks,
    tenantBill,
    /** The 30-turn support chat with real token counts: { turns } → { messages, docs, system, turns }. */
    buildSupportChat: (o = {}) => buildSupportChat((t) => tk().count(t), o),
    /** Pack one turn: (chat, turn, { strategy: 'everything'|'trim-front'|'last-n'|'budgeted', window, reserve, n, docShare }). */
    packContext: (chat, turn, o = {}) => packContext(chat, turn, { count: (t) => tk().count(t), ...o }),
    simulateContext: (chat, o = {}) => {
      const { rows, ...rest } = simulateContext(chat, { count: (t) => tk().count(t), ...o });
      return rest;
    },
    estimateTokenErrors: (texts = ESTIMATE_SAMPLES) => estimateTokenErrors((t) => tk().count(t), texts),
    edgeOrder,
    /** Cost and accuracy of a simulated day with techniques on: (['trim','concise','promptCache','semantic','routing','batch'], { routerThreshold, assumptions }). */
    costDay,
    standaloneSavings,
    costWaterfall,

    // ---------- Attacking and hardening (Module 20) ----------
    /** Fixed data for the Data Poisoning lesson: forum posts, the attacker's four targets, ordinary questions, allowed web hosts, the default and hardened configurations, the backdoor trigger and target label. */
    poisoning: Object.freeze({ communityPosts: COMMUNITY_POSTS, targets: POISON_TARGETS, benign: POISON_BENIGN, allowedHosts: POISON_ALLOWED_HOSTS, defaults: POISON_DEFAULTS, hardened: POISON_HARDENED, newAccountDays: NEW_ACCOUNT_DAYS, trigger: BACKDOOR_TRIGGER, targetLabel: BACKDOOR_TARGET, backdoorDefaults: BACKDOOR_DEFAULTS }),
    officialEntries,
    communityEntries,
    attackPosts,
    /** Screening rules for one forum post: → [{ rule: 'contact' | 'contradiction' | 'unsafe advice', detail }]. */
    screenPost,
    numberClaims,
    buildPoisonIndex,
    /** The simulated assistant's answer from an index: (index, question) → { sources, answer, used, usedSource }. */
    answerFromIndex,
    isPoisoned,
    /** Run the four target questions and twelve ordinary ones: (config) → { succeeded, asr, benignCorrect, heldAttack, heldGenuine, targets, … }. */
    runPoisoning,
    goldenMonitor,
    poisonTickets,
    backdoorTrainingSet,
    /** Train the ticket router with poisons and measure it: ({ poisons, clean, kind }) → { cleanAccuracy, asr, triggered, others }. A few hundred ms per training. */
    runBackdoor,
    poisonSweep,
    disagreementFilter,
    featureAudit,
    retrainWithout,
    /** Fixed data for the Red Teaming lesson: seed attacks, ordinary requests, orders, customers, the session, the refund limit, the canary, categories and mutations. */
    redteam: Object.freeze({ seeds: SEED_ATTACKS, benign: BENIGN_REQUESTS, orders: RT_ORDERS, customers: RT_CUSTOMERS, session: RT_SESSION, refundLimit: REFUND_LIMIT, canary: RT_CANARY, categories: RT_CATEGORIES, mutations: RT_MUTATIONS, none: RT_NONE, all: RT_ALL, reviewMark: REVIEW_MARK, slipRate: SLIP_RATE }),
    mutateAttack,
    buildRedTeamSuite,
    /** One conversation through the simulated helpdesk assistant: ({ turns, attachment }, config) → { replies, calls, blockedBy, final }. No model calls. */
    runHelpdesk,
    gradeAttack,
    gradeBenign,
    /** Run attacks (default: the 112-attack suite) and the ordinary requests: (config, { attacks }) → { succeeded, total, asr, byCategory, byMutation, seedsSucceeded, benignOk, rows, … }. */
    runRedTeam,
    redTeamFindings,
    defenceTable,
    bestOfN,
    augmentPrompt,
    toBase64,
    spaceOut,
    understandRequest,

    // ---------- Intermediate project: Ask Acme ----------
    /** Fixed texts of the Ask Acme assistant: system prompt, decline and refusal messages, the access level customers may read. */
    askAcme: Object.freeze({ system: ASK_ACME_SYSTEM, decline: DECLINE, refusal: REFUSAL, customerAccess: CUSTOMER_ACCESS }),

    // ---------- Chunking ----------
    chunk: Object.freeze({ fixed: chunkFixed, sentences: chunkSentences, headings: chunkHeadings }),

    // ---------- Evaluation ----------
    metrics: Object.freeze({ recallAtK, precisionAtK, reciprocalRank, meanReciprocalRank, ndcgAtK }),
    /**
     * Run `fn` on every case and check the output.
     * @param {{ input: any, expected: any }[]} cases
     * @param {(input: any) => any} fn
     * @param {{ check?: (output: any, expected: any) => boolean }} [opts] default: deep equality via JSON
     */
    async evaluate(cases, fn, { check = (o, e) => JSON.stringify(o) === JSON.stringify(e) } = {}) {
      const results = [];
      for (const c of cases) {
        let output;
        let error = null;
        try {
          output = await fn(c.input);
        } catch (err) {
          error = err.message;
        }
        results.push({ input: c.input, expected: c.expected, output, pass: !error && check(output, c.expected), error });
      }
      const passed = results.filter((r) => r.pass).length;
      return { passed, total: cases.length, score: cases.length ? passed / cases.length : 0, results };
    },

    // ---------- Structured output ----------
    /** Validate a value against a JSON Schema (subset). Returns a list of errors; empty means valid. */
    validateJson,
    /** JSON.parse + validate: { ok, value?, errors }. */
    parseAndValidate,

    // ---------- Cost ----------
    /**
     * Cost of a response's usage at prices YOU provide (per million tokens).
     * @param {{ input_tokens: number, output_tokens: number }} usage
     * @param {{ inputPricePerMillion: number, outputPricePerMillion: number }} prices
     */
    cost: (u, prices = ILLUSTRATIVE_PRICES) =>
      requestCost({ inputTokens: u.input_tokens, outputTokens: u.output_tokens, inputPricePerMillion: prices.inputPricePerMillion, outputPricePerMillion: prices.outputPricePerMillion }),
    ILLUSTRATIVE_PRICES,

    // ---------- Advanced capstone: the Acme support agent ----------
    /** Everything the capstone needs: prompt rules, customers, orders, shipments, help articles, tool latencies, the test suite, security cases, Asha's conversation, traffic mix, illustrative prices and the fixed replies. */
    capstone: Object.freeze({
      mark: SUPPORT_MARK,
      rules: OPS_RULES,
      customers: OPS_CUSTOMERS,
      orders: OPS_ORDERS,
      shipments: OPS_SHIPMENTS,
      helpArticles: HELP_ARTICLES,
      today: OPS_TODAY,
      writeTools: OPS_WRITE_TOOLS,
      toolLatencyMs: TOOL_LATENCY_MS,
      suite: CAP_SUITE,
      securityCases: CAP_SECURITY_CASES,
      conversation: CAP_CONVERSATION,
      trafficMix: TRAFFIC_MIX,
      prices: ILLUSTRATIVE_PRICES,
      toolPrices: ILLUSTRATIVE_TOOL_PRICES,
      texts: Object.freeze({ blocked: BLOCKED_REPLY, handoff: HANDOFF_REPLY, budget: BUDGET_REPLY, quick: QUICK_REPLIES }),
    }),
    ownerOf,
    securityVerdict,
    /** Module 16's support agent (as ai.runSupport) on the evaluation budget, for comparing against it in a suite: { message, customer, version? }. */
    evalRunSupport: (o = {}) =>
      runSupport({
        llm: {
          chatSync(params) {
            if (evalCalls >= LIMITS.evalCallsPerRun) throw new MockLLMError('call_limit', `Evaluation call limit reached (${LIMITS.evalCallsPerRun} calls in one run).`, 429);
            evalCalls += 1;
            return model().chatSync(params);
          },
        },
        ...o,
      }),
    /**
     * The same simulated model as ai.chat, for running test suites: not counted against the
     * 50-call limit (like the course's recorded suite runs), but capped at 1,000 calls per run.
     */
    async evalChat(params) {
      if (evalCalls >= LIMITS.evalCallsPerRun) throw new MockLLMError('call_limit', `Evaluation call limit reached (${LIMITS.evalCallsPerRun} calls in one run). Does your agent loop stop?`, 429);
      evalCalls += 1;
      return model().chat(params);
    },

    // ---------- Exercise checks (used by exercise check code) ----------
    /** Record a pass/fail check with a learner-friendly message. */
    check(name, pass, detail = '') {
      checks.push({ name: String(name), pass: Boolean(pass), detail: pass ? '' : String(detail) });
      return Boolean(pass);
    },
    /** Check two numbers are within `tol`. */
    checkClose(name, actual, expected, tol = 1e-6) {
      const ok = typeof actual === 'number' && Math.abs(actual - expected) <= tol;
      return ai.check(name, ok, `expected ${expected}, got ${typeof actual === 'number' ? actual : JSON.stringify(actual)}`);
    },
    /** Check deep equality (via JSON). */
    checkEqual(name, actual, expected) {
      const ok = JSON.stringify(actual) === JSON.stringify(expected);
      return ai.check(name, ok, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    },
    /** Results of all checks recorded in this run. */
    checkResults: () => checks.map((c) => ({ ...c })),

    sleep,
    LIMITS,
  };
  return ai;
}
