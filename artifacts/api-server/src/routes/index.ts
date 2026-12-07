import { Router, type IRouter } from "express";
import { blockObserverWrites, blockObserverHiddenSections } from "../middlewares/auth";
import healthRouter from "./health";
import platformRouter from "./platform";
import curriculumRouter from "./curriculum";
import storageRouter from "./storage";
import studyRouter from "./study";
import authRouter from "./auth";
import foundationRouter from "./foundation";
import organizationRouter from "./organization";
import preparationRouter from "./preparation";
import reportRouter from "./report";
import cloudinaryRouter from "./cloudinary";
import studentPortalRouter from "./student-portal";

const router: IRouter = Router();

// أول سطر في كل /api: حساب الرقابة يقرأ ولا يكتب أبداً، وقسماه المحجوبان
// («إعداد التأسيس» و«إدارة المنصة») لا يفتحان له لا قراءة ولا كتابة
// — باستثناء توقيعه على التحضير: فهو وظيفته الوحيدة التي يكتب فيها.
router.use(blockObserverWrites);
router.use(blockObserverHiddenSections);

router.use(healthRouter);
router.use(platformRouter);
router.use(curriculumRouter);
router.use(storageRouter);
router.use(studyRouter);
router.use(authRouter);
router.use(foundationRouter);
router.use(organizationRouter);
router.use(preparationRouter);
router.use(reportRouter);
router.use(cloudinaryRouter);
router.use(studentPortalRouter);

export default router;
