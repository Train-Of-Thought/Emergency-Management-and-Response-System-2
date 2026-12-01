--
-- PostgreSQL database dump
--

\restrict GA1H1dmchRaxieyndXCYgBmgex0cLUdiVXAkB4YCBlgeCulM6QPhM7oIIa14p6M

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

-- Started on 2026-11-14 19:36:42

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- TOC entry 248 (class 1259 OID 16934)
-- Name: activity_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.activity_logs (
    log_id integer NOT NULL,
    actor_user_id integer,
    activity_type character varying(80) NOT NULL,
    description text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.activity_logs OWNER TO postgres;

--
-- TOC entry 247 (class 1259 OID 16933)
-- Name: activity_logs_log_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.activity_logs ALTER COLUMN log_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.activity_logs_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 222 (class 1259 OID 16619)
-- Name: barangays; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.barangays (
    barangay_id integer NOT NULL,
    barangay_name character varying(100) NOT NULL
);


ALTER TABLE public.barangays OWNER TO postgres;

--
-- TOC entry 221 (class 1259 OID 16618)
-- Name: barangays_barangay_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.barangays ALTER COLUMN barangay_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.barangays_barangay_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 244 (class 1259 OID 16877)
-- Name: dispatches; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.dispatches (
    dispatch_id integer NOT NULL,
    report_id integer NOT NULL,
    unit_id integer NOT NULL,
    dispatcher_id integer NOT NULL,
    dispatch_status character varying(30) DEFAULT 'Assigned'::character varying NOT NULL,
    assigned_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    dispatched_at timestamp with time zone,
    arrived_at timestamp with time zone,
    completed_at timestamp with time zone,
    notes text
);


ALTER TABLE public.dispatches OWNER TO postgres;

--
-- TOC entry 243 (class 1259 OID 16876)
-- Name: dispatches_dispatch_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.dispatches ALTER COLUMN dispatch_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.dispatches_dispatch_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 234 (class 1259 OID 16740)
-- Name: identity_verifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.identity_verifications (
    verification_id integer NOT NULL,
    user_id integer NOT NULL,
    reviewed_by integer,
    id_type character varying(50) NOT NULL,
    id_document_path text NOT NULL,
    verification_status character varying(30) DEFAULT 'Pending'::character varying NOT NULL,
    submitted_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    reviewed_at timestamp with time zone,
    remarks text
);


ALTER TABLE public.identity_verifications OWNER TO postgres;

--
-- TOC entry 233 (class 1259 OID 16739)
-- Name: identity_verifications_verification_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.identity_verifications ALTER COLUMN verification_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.identity_verifications_verification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 224 (class 1259 OID 16629)
-- Name: incident_categories; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.incident_categories (
    category_id integer NOT NULL,
    category_name character varying(100) NOT NULL,
    description text
);


ALTER TABLE public.incident_categories OWNER TO postgres;

--
-- TOC entry 223 (class 1259 OID 16628)
-- Name: incident_categories_category_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.incident_categories ALTER COLUMN category_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.incident_categories_category_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 240 (class 1259 OID 16828)
-- Name: incident_locations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.incident_locations (
    location_id integer NOT NULL,
    report_id integer NOT NULL,
    barangay_id integer NOT NULL,
    address character varying(255) NOT NULL,
    landmark character varying(255),
    latitude numeric(10,7),
    longitude numeric(10,7),
    CONSTRAINT incident_locations_latitude_range CHECK (((latitude IS NULL) OR ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))),
    CONSTRAINT incident_locations_longitude_range CHECK (((longitude IS NULL) OR ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))))
);


ALTER TABLE public.incident_locations OWNER TO postgres;

--
-- TOC entry 239 (class 1259 OID 16827)
-- Name: incident_locations_location_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.incident_locations ALTER COLUMN location_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.incident_locations_location_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 238 (class 1259 OID 16798)
-- Name: incident_reports; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.incident_reports (
    report_id integer NOT NULL,
    reporter_id integer,
    category_id integer NOT NULL,
    reference_number character varying(50) NOT NULL,
    report_source character varying(50) NOT NULL,
    description text NOT NULL,
    severity character varying(30) NOT NULL,
    status character varying(30) DEFAULT 'Pending'::character varying NOT NULL,
    incident_datetime timestamp with time zone,
    reported_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.incident_reports OWNER TO postgres;

--
-- TOC entry 237 (class 1259 OID 16797)
-- Name: incident_reports_report_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.incident_reports ALTER COLUMN report_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.incident_reports_report_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 242 (class 1259 OID 16854)
-- Name: incident_status_history; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.incident_status_history (
    history_id integer NOT NULL,
    report_id integer NOT NULL,
    changed_by integer,
    previous_status character varying(30),
    new_status character varying(30) NOT NULL,
    remarks text,
    changed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.incident_status_history OWNER TO postgres;

--
-- TOC entry 241 (class 1259 OID 16853)
-- Name: incident_status_history_history_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.incident_status_history ALTER COLUMN history_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.incident_status_history_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 251 (class 1259 OID 16984)
-- Name: mobile_verification_codes; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.mobile_verification_codes (
    verification_id integer NOT NULL,
    mobile_number character varying(20) NOT NULL,
    otp_hash character varying(255) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    invalidated_at timestamp with time zone,
    consumed_at timestamp with time zone,
    CONSTRAINT mobile_verification_codes_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT mobile_verification_codes_consumption_check CHECK (((consumed_at IS NULL) OR ((verified_at IS NOT NULL) AND (invalidated_at IS NULL)))),
    CONSTRAINT mobile_verification_codes_valid_state_check CHECK (((verified_at IS NULL) OR (invalidated_at IS NULL)))
);


ALTER TABLE public.mobile_verification_codes OWNER TO postgres;

--
-- TOC entry 250 (class 1259 OID 16983)
-- Name: mobile_verification_codes_verification_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.mobile_verification_codes ALTER COLUMN verification_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.mobile_verification_codes_verification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 246 (class 1259 OID 16908)
-- Name: notifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.notifications (
    notification_id integer NOT NULL,
    user_id integer NOT NULL,
    report_id integer,
    message text NOT NULL,
    channel character varying(30) NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.notifications OWNER TO postgres;

--
-- TOC entry 245 (class 1259 OID 16907)
-- Name: notifications_notification_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.notifications ALTER COLUMN notification_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.notifications_notification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 236 (class 1259 OID 16766)
-- Name: registration_requests; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.registration_requests (
    request_id integer NOT NULL,
    user_id integer,
    requested_role_id integer NOT NULL,
    reviewed_by integer,
    request_type character varying(50) NOT NULL,
    full_name character varying(160) NOT NULL,
    mobile_number character varying(20) NOT NULL,
    details text,
    request_status character varying(30) DEFAULT 'Pending'::character varying NOT NULL,
    submitted_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    reviewed_at timestamp with time zone
);


ALTER TABLE public.registration_requests OWNER TO postgres;

--
-- TOC entry 235 (class 1259 OID 16765)
-- Name: registration_requests_request_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.registration_requests ALTER COLUMN request_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.registration_requests_request_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 231 (class 1259 OID 16702)
-- Name: resident_profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.resident_profiles (
    user_id integer NOT NULL,
    barangay_id integer NOT NULL,
    first_name character varying(80) NOT NULL,
    middle_name character varying(80),
    surname character varying(80) NOT NULL,
    complete_address character varying(255) NOT NULL
);


ALTER TABLE public.resident_profiles OWNER TO postgres;

--
-- TOC entry 226 (class 1259 OID 16641)
-- Name: response_units; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.response_units (
    unit_id integer NOT NULL,
    unit_code character varying(50) NOT NULL,
    unit_type character varying(80) NOT NULL,
    availability_status character varying(30) DEFAULT 'Available'::character varying NOT NULL
);


ALTER TABLE public.response_units OWNER TO postgres;

--
-- TOC entry 225 (class 1259 OID 16640)
-- Name: response_units_unit_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.response_units ALTER COLUMN unit_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.response_units_unit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 220 (class 1259 OID 16607)
-- Name: roles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.roles (
    role_id integer NOT NULL,
    role_name character varying(50) NOT NULL,
    description text
);


ALTER TABLE public.roles OWNER TO postgres;

--
-- TOC entry 219 (class 1259 OID 16606)
-- Name: roles_role_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.roles ALTER COLUMN role_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.roles_role_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 232 (class 1259 OID 16722)
-- Name: staff_profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.staff_profiles (
    user_id integer NOT NULL,
    unit_id integer,
    staff_type character varying(50) NOT NULL,
    shift character varying(50)
);


ALTER TABLE public.staff_profiles OWNER TO postgres;

--
-- TOC entry 230 (class 1259 OID 16681)
-- Name: user_mfa; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.user_mfa (
    mfa_id integer NOT NULL,
    user_id integer NOT NULL,
    mfa_secret_encrypted text NOT NULL,
    is_enabled boolean DEFAULT false NOT NULL,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public.user_mfa OWNER TO postgres;

--
-- TOC entry 229 (class 1259 OID 16680)
-- Name: user_mfa_mfa_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.user_mfa ALTER COLUMN mfa_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.user_mfa_mfa_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 249 (class 1259 OID 16972)
-- Name: user_sessions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.user_sessions (
    sid character varying NOT NULL,
    sess json NOT NULL,
    expire timestamp(6) without time zone NOT NULL
);


ALTER TABLE public.user_sessions OWNER TO postgres;

--
-- TOC entry 228 (class 1259 OID 16654)
-- Name: users; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.users (
    user_id integer NOT NULL,
    role_id integer NOT NULL,
    mobile_number character varying(20) NOT NULL,
    mpin_hash character varying(255),
    password_hash character varying(255),
    mobile_verified boolean DEFAULT false NOT NULL,
    account_status character varying(30) DEFAULT 'Pending'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    failed_login_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    last_failed_login_at timestamp with time zone,
    CONSTRAINT users_credential_choice CHECK ((((mpin_hash IS NOT NULL) AND (password_hash IS NULL)) OR ((mpin_hash IS NULL) AND (password_hash IS NOT NULL))))
);


ALTER TABLE public.users OWNER TO postgres;

--
-- TOC entry 227 (class 1259 OID 16653)
-- Name: users_user_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.users ALTER COLUMN user_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.users_user_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 4928 (class 2606 OID 16945)
-- Name: activity_logs activity_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.activity_logs
    ADD CONSTRAINT activity_logs_pkey PRIMARY KEY (log_id);


--
-- TOC entry 4872 (class 2606 OID 16627)
-- Name: barangays barangays_barangay_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.barangays
    ADD CONSTRAINT barangays_barangay_name_key UNIQUE (barangay_name);


--
-- TOC entry 4874 (class 2606 OID 16625)
-- Name: barangays barangays_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.barangays
    ADD CONSTRAINT barangays_pkey PRIMARY KEY (barangay_id);


--
-- TOC entry 4921 (class 2606 OID 16891)
-- Name: dispatches dispatches_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.dispatches
    ADD CONSTRAINT dispatches_pkey PRIMARY KEY (dispatch_id);


--
-- TOC entry 4899 (class 2606 OID 16754)
-- Name: identity_verifications identity_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.identity_verifications
    ADD CONSTRAINT identity_verifications_pkey PRIMARY KEY (verification_id);


--
-- TOC entry 4876 (class 2606 OID 16639)
-- Name: incident_categories incident_categories_category_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_categories
    ADD CONSTRAINT incident_categories_category_name_key UNIQUE (category_name);


--
-- TOC entry 4878 (class 2606 OID 16637)
-- Name: incident_categories incident_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_categories
    ADD CONSTRAINT incident_categories_pkey PRIMARY KEY (category_id);


--
-- TOC entry 4914 (class 2606 OID 16840)
-- Name: incident_locations incident_locations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_locations
    ADD CONSTRAINT incident_locations_pkey PRIMARY KEY (location_id);


--
-- TOC entry 4916 (class 2606 OID 16842)
-- Name: incident_locations incident_locations_report_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_locations
    ADD CONSTRAINT incident_locations_report_id_key UNIQUE (report_id);


--
-- TOC entry 4910 (class 2606 OID 16814)
-- Name: incident_reports incident_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_reports
    ADD CONSTRAINT incident_reports_pkey PRIMARY KEY (report_id);


--
-- TOC entry 4912 (class 2606 OID 16816)
-- Name: incident_reports incident_reports_reference_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_reports
    ADD CONSTRAINT incident_reports_reference_number_key UNIQUE (reference_number);


--
-- TOC entry 4919 (class 2606 OID 16865)
-- Name: incident_status_history incident_status_history_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_status_history
    ADD CONSTRAINT incident_status_history_pkey PRIMARY KEY (history_id);


--
-- TOC entry 4936 (class 2606 OID 16997)
-- Name: mobile_verification_codes mobile_verification_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.mobile_verification_codes
    ADD CONSTRAINT mobile_verification_codes_pkey PRIMARY KEY (verification_id);


--
-- TOC entry 4926 (class 2606 OID 16922)
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (notification_id);


--
-- TOC entry 4904 (class 2606 OID 16781)
-- Name: registration_requests registration_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.registration_requests
    ADD CONSTRAINT registration_requests_pkey PRIMARY KEY (request_id);


--
-- TOC entry 4894 (class 2606 OID 16711)
-- Name: resident_profiles resident_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.resident_profiles
    ADD CONSTRAINT resident_profiles_pkey PRIMARY KEY (user_id);


--
-- TOC entry 4880 (class 2606 OID 16650)
-- Name: response_units response_units_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.response_units
    ADD CONSTRAINT response_units_pkey PRIMARY KEY (unit_id);


--
-- TOC entry 4882 (class 2606 OID 16652)
-- Name: response_units response_units_unit_code_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.response_units
    ADD CONSTRAINT response_units_unit_code_key UNIQUE (unit_code);


--
-- TOC entry 4868 (class 2606 OID 16615)
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (role_id);


--
-- TOC entry 4870 (class 2606 OID 16617)
-- Name: roles roles_role_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_role_name_key UNIQUE (role_name);


--
-- TOC entry 4897 (class 2606 OID 16728)
-- Name: staff_profiles staff_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_pkey PRIMARY KEY (user_id);


--
-- TOC entry 4889 (class 2606 OID 16694)
-- Name: user_mfa user_mfa_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_mfa
    ADD CONSTRAINT user_mfa_pkey PRIMARY KEY (mfa_id);


--
-- TOC entry 4891 (class 2606 OID 16696)
-- Name: user_mfa user_mfa_user_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_mfa
    ADD CONSTRAINT user_mfa_user_id_key UNIQUE (user_id);


--
-- TOC entry 4932 (class 2606 OID 16981)
-- Name: user_sessions user_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (sid);


--
-- TOC entry 4885 (class 2606 OID 16674)
-- Name: users users_mobile_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_mobile_number_key UNIQUE (mobile_number);


--
-- TOC entry 4887 (class 2606 OID 16672)
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- TOC entry 4929 (class 1259 OID 16965)
-- Name: idx_activity_logs_actor_user_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_activity_logs_actor_user_id ON public.activity_logs USING btree (actor_user_id);


--
-- TOC entry 4922 (class 1259 OID 16962)
-- Name: idx_dispatches_report_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_dispatches_report_id ON public.dispatches USING btree (report_id);


--
-- TOC entry 4923 (class 1259 OID 16963)
-- Name: idx_dispatches_unit_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_dispatches_unit_id ON public.dispatches USING btree (unit_id);


--
-- TOC entry 4900 (class 1259 OID 16955)
-- Name: idx_identity_verifications_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_identity_verifications_status ON public.identity_verifications USING btree (verification_status);


--
-- TOC entry 4901 (class 1259 OID 16954)
-- Name: idx_identity_verifications_user_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_identity_verifications_user_id ON public.identity_verifications USING btree (user_id);


--
-- TOC entry 4905 (class 1259 OID 16958)
-- Name: idx_incident_reports_category_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_incident_reports_category_id ON public.incident_reports USING btree (category_id);


--
-- TOC entry 4906 (class 1259 OID 16960)
-- Name: idx_incident_reports_reported_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_incident_reports_reported_at ON public.incident_reports USING btree (reported_at);


--
-- TOC entry 4907 (class 1259 OID 16957)
-- Name: idx_incident_reports_reporter_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_incident_reports_reporter_id ON public.incident_reports USING btree (reporter_id);


--
-- TOC entry 4908 (class 1259 OID 16959)
-- Name: idx_incident_reports_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_incident_reports_status ON public.incident_reports USING btree (status);


--
-- TOC entry 4917 (class 1259 OID 16961)
-- Name: idx_incident_status_history_report_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_incident_status_history_report_id ON public.incident_status_history USING btree (report_id);


--
-- TOC entry 4933 (class 1259 OID 16999)
-- Name: idx_mobile_verification_codes_expires_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_mobile_verification_codes_expires_at ON public.mobile_verification_codes USING btree (expires_at);


--
-- TOC entry 4934 (class 1259 OID 16998)
-- Name: idx_mobile_verification_codes_mobile_number; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_mobile_verification_codes_mobile_number ON public.mobile_verification_codes USING btree (mobile_number);


--
-- TOC entry 4924 (class 1259 OID 16964)
-- Name: idx_notifications_user_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);


--
-- TOC entry 4902 (class 1259 OID 16956)
-- Name: idx_registration_requests_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_registration_requests_status ON public.registration_requests USING btree (request_status);


--
-- TOC entry 4892 (class 1259 OID 16952)
-- Name: idx_resident_profiles_barangay_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_resident_profiles_barangay_id ON public.resident_profiles USING btree (barangay_id);


--
-- TOC entry 4895 (class 1259 OID 16953)
-- Name: idx_staff_profiles_unit_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_staff_profiles_unit_id ON public.staff_profiles USING btree (unit_id);


--
-- TOC entry 4930 (class 1259 OID 16982)
-- Name: idx_user_sessions_expire; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_user_sessions_expire ON public.user_sessions USING btree (expire);


--
-- TOC entry 4883 (class 1259 OID 16951)
-- Name: idx_users_role_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_users_role_id ON public.users USING btree (role_id);


--
-- TOC entry 4959 (class 2606 OID 16946)
-- Name: activity_logs activity_logs_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.activity_logs
    ADD CONSTRAINT activity_logs_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(user_id);


--
-- TOC entry 4954 (class 2606 OID 16902)
-- Name: dispatches dispatches_dispatcher_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.dispatches
    ADD CONSTRAINT dispatches_dispatcher_id_fkey FOREIGN KEY (dispatcher_id) REFERENCES public.users(user_id);


--
-- TOC entry 4955 (class 2606 OID 16892)
-- Name: dispatches dispatches_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.dispatches
    ADD CONSTRAINT dispatches_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.incident_reports(report_id);


--
-- TOC entry 4956 (class 2606 OID 16897)
-- Name: dispatches dispatches_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.dispatches
    ADD CONSTRAINT dispatches_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.response_units(unit_id);


--
-- TOC entry 4943 (class 2606 OID 16760)
-- Name: identity_verifications identity_verifications_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.identity_verifications
    ADD CONSTRAINT identity_verifications_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(user_id);


--
-- TOC entry 4944 (class 2606 OID 16755)
-- Name: identity_verifications identity_verifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.identity_verifications
    ADD CONSTRAINT identity_verifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.resident_profiles(user_id);


--
-- TOC entry 4950 (class 2606 OID 16848)
-- Name: incident_locations incident_locations_barangay_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_locations
    ADD CONSTRAINT incident_locations_barangay_id_fkey FOREIGN KEY (barangay_id) REFERENCES public.barangays(barangay_id);


--
-- TOC entry 4951 (class 2606 OID 16843)
-- Name: incident_locations incident_locations_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_locations
    ADD CONSTRAINT incident_locations_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.incident_reports(report_id);


--
-- TOC entry 4948 (class 2606 OID 16822)
-- Name: incident_reports incident_reports_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_reports
    ADD CONSTRAINT incident_reports_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.incident_categories(category_id);


--
-- TOC entry 4949 (class 2606 OID 16817)
-- Name: incident_reports incident_reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_reports
    ADD CONSTRAINT incident_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.users(user_id);


--
-- TOC entry 4952 (class 2606 OID 16871)
-- Name: incident_status_history incident_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_status_history
    ADD CONSTRAINT incident_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(user_id);


--
-- TOC entry 4953 (class 2606 OID 16866)
-- Name: incident_status_history incident_status_history_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.incident_status_history
    ADD CONSTRAINT incident_status_history_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.incident_reports(report_id);


--
-- TOC entry 4957 (class 2606 OID 16928)
-- Name: notifications notifications_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.incident_reports(report_id);


--
-- TOC entry 4958 (class 2606 OID 16923)
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- TOC entry 4945 (class 2606 OID 16787)
-- Name: registration_requests registration_requests_requested_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.registration_requests
    ADD CONSTRAINT registration_requests_requested_role_id_fkey FOREIGN KEY (requested_role_id) REFERENCES public.roles(role_id);


--
-- TOC entry 4946 (class 2606 OID 16792)
-- Name: registration_requests registration_requests_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.registration_requests
    ADD CONSTRAINT registration_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(user_id);


--
-- TOC entry 4947 (class 2606 OID 16782)
-- Name: registration_requests registration_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.registration_requests
    ADD CONSTRAINT registration_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- TOC entry 4939 (class 2606 OID 16717)
-- Name: resident_profiles resident_profiles_barangay_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.resident_profiles
    ADD CONSTRAINT resident_profiles_barangay_id_fkey FOREIGN KEY (barangay_id) REFERENCES public.barangays(barangay_id);


--
-- TOC entry 4940 (class 2606 OID 16712)
-- Name: resident_profiles resident_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.resident_profiles
    ADD CONSTRAINT resident_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- TOC entry 4941 (class 2606 OID 16734)
-- Name: staff_profiles staff_profiles_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.response_units(unit_id);


--
-- TOC entry 4942 (class 2606 OID 16729)
-- Name: staff_profiles staff_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.staff_profiles
    ADD CONSTRAINT staff_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- TOC entry 4938 (class 2606 OID 16697)
-- Name: user_mfa user_mfa_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_mfa
    ADD CONSTRAINT user_mfa_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- TOC entry 4937 (class 2606 OID 16675)
-- Name: users users_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(role_id);


--
-- TOC entry 5112 (class 0 OID 0)
-- Dependencies: 5
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO emrs_app;


--
-- TOC entry 5113 (class 0 OID 0)
-- Dependencies: 248
-- Name: TABLE activity_logs; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.activity_logs TO emrs_app;


--
-- TOC entry 5114 (class 0 OID 0)
-- Dependencies: 247
-- Name: SEQUENCE activity_logs_log_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.activity_logs_log_id_seq TO emrs_app;


--
-- TOC entry 5115 (class 0 OID 0)
-- Dependencies: 222
-- Name: TABLE barangays; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.barangays TO emrs_app;


--
-- TOC entry 5116 (class 0 OID 0)
-- Dependencies: 221
-- Name: SEQUENCE barangays_barangay_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.barangays_barangay_id_seq TO emrs_app;


--
-- TOC entry 5117 (class 0 OID 0)
-- Dependencies: 244
-- Name: TABLE dispatches; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.dispatches TO emrs_app;


--
-- TOC entry 5118 (class 0 OID 0)
-- Dependencies: 243
-- Name: SEQUENCE dispatches_dispatch_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.dispatches_dispatch_id_seq TO emrs_app;


--
-- TOC entry 5119 (class 0 OID 0)
-- Dependencies: 234
-- Name: TABLE identity_verifications; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.identity_verifications TO emrs_app;


--
-- TOC entry 5120 (class 0 OID 0)
-- Dependencies: 233
-- Name: SEQUENCE identity_verifications_verification_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.identity_verifications_verification_id_seq TO emrs_app;


--
-- TOC entry 5121 (class 0 OID 0)
-- Dependencies: 224
-- Name: TABLE incident_categories; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.incident_categories TO emrs_app;


--
-- TOC entry 5122 (class 0 OID 0)
-- Dependencies: 223
-- Name: SEQUENCE incident_categories_category_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.incident_categories_category_id_seq TO emrs_app;


--
-- TOC entry 5123 (class 0 OID 0)
-- Dependencies: 240
-- Name: TABLE incident_locations; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.incident_locations TO emrs_app;


--
-- TOC entry 5124 (class 0 OID 0)
-- Dependencies: 239
-- Name: SEQUENCE incident_locations_location_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.incident_locations_location_id_seq TO emrs_app;


--
-- TOC entry 5125 (class 0 OID 0)
-- Dependencies: 238
-- Name: TABLE incident_reports; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.incident_reports TO emrs_app;


--
-- TOC entry 5126 (class 0 OID 0)
-- Dependencies: 237
-- Name: SEQUENCE incident_reports_report_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.incident_reports_report_id_seq TO emrs_app;


--
-- TOC entry 5127 (class 0 OID 0)
-- Dependencies: 242
-- Name: TABLE incident_status_history; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.incident_status_history TO emrs_app;


--
-- TOC entry 5128 (class 0 OID 0)
-- Dependencies: 241
-- Name: SEQUENCE incident_status_history_history_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.incident_status_history_history_id_seq TO emrs_app;


--
-- TOC entry 5129 (class 0 OID 0)
-- Dependencies: 251
-- Name: TABLE mobile_verification_codes; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.mobile_verification_codes TO emrs_app;


--
-- TOC entry 5130 (class 0 OID 0)
-- Dependencies: 250
-- Name: SEQUENCE mobile_verification_codes_verification_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.mobile_verification_codes_verification_id_seq TO emrs_app;


--
-- TOC entry 5131 (class 0 OID 0)
-- Dependencies: 246
-- Name: TABLE notifications; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notifications TO emrs_app;


--
-- TOC entry 5132 (class 0 OID 0)
-- Dependencies: 245
-- Name: SEQUENCE notifications_notification_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.notifications_notification_id_seq TO emrs_app;


--
-- TOC entry 5133 (class 0 OID 0)
-- Dependencies: 236
-- Name: TABLE registration_requests; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.registration_requests TO emrs_app;


--
-- TOC entry 5134 (class 0 OID 0)
-- Dependencies: 235
-- Name: SEQUENCE registration_requests_request_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.registration_requests_request_id_seq TO emrs_app;


--
-- TOC entry 5135 (class 0 OID 0)
-- Dependencies: 231
-- Name: TABLE resident_profiles; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.resident_profiles TO emrs_app;


--
-- TOC entry 5136 (class 0 OID 0)
-- Dependencies: 226
-- Name: TABLE response_units; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.response_units TO emrs_app;


--
-- TOC entry 5137 (class 0 OID 0)
-- Dependencies: 225
-- Name: SEQUENCE response_units_unit_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.response_units_unit_id_seq TO emrs_app;


--
-- TOC entry 5138 (class 0 OID 0)
-- Dependencies: 220
-- Name: TABLE roles; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.roles TO emrs_app;


--
-- TOC entry 5139 (class 0 OID 0)
-- Dependencies: 219
-- Name: SEQUENCE roles_role_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.roles_role_id_seq TO emrs_app;


--
-- TOC entry 5140 (class 0 OID 0)
-- Dependencies: 232
-- Name: TABLE staff_profiles; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.staff_profiles TO emrs_app;


--
-- TOC entry 5141 (class 0 OID 0)
-- Dependencies: 230
-- Name: TABLE user_mfa; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.user_mfa TO emrs_app;


--
-- TOC entry 5142 (class 0 OID 0)
-- Dependencies: 229
-- Name: SEQUENCE user_mfa_mfa_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.user_mfa_mfa_id_seq TO emrs_app;


--
-- TOC entry 5143 (class 0 OID 0)
-- Dependencies: 249
-- Name: TABLE user_sessions; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.user_sessions TO emrs_app;


--
-- TOC entry 5144 (class 0 OID 0)
-- Dependencies: 228
-- Name: TABLE users; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.users TO emrs_app;


--
-- TOC entry 5145 (class 0 OID 0)
-- Dependencies: 227
-- Name: SEQUENCE users_user_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,USAGE ON SEQUENCE public.users_user_id_seq TO emrs_app;


--
-- TOC entry 2135 (class 826 OID 16969)
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT,USAGE ON SEQUENCES TO emrs_app;


--
-- TOC entry 2134 (class 826 OID 16968)
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO emrs_app;


-- Completed on 2026-11-14 19:36:42

--
-- PostgreSQL database dump complete
--



-- ============================== RESIDENT SOS ALERTS ==============================

CREATE TABLE public.sos_alerts (
    alert_id integer NOT NULL,
    resident_id integer NOT NULL,
    request_id uuid NOT NULL,
    reference_number character varying(50) NOT NULL,
    latitude numeric(10,7),
    longitude numeric(10,7),
    location_status character varying(30) DEFAULT 'Unavailable'::character varying NOT NULL,
    alert_status character varying(30) DEFAULT 'Pending'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    acknowledged_by integer,
    acknowledged_at timestamp with time zone,
    CONSTRAINT sos_alerts_latitude_range CHECK (((latitude IS NULL) OR ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))),
    CONSTRAINT sos_alerts_longitude_range CHECK (((longitude IS NULL) OR ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))),
    CONSTRAINT sos_alerts_coordinate_pair CHECK (((latitude IS NULL) = (longitude IS NULL))),
    CONSTRAINT sos_alerts_location_status_check CHECK (((location_status)::text = ANY ((ARRAY['Available'::character varying, 'Unavailable'::character varying, 'Permission Denied'::character varying, 'Timed Out'::character varying])::text[]))),
    CONSTRAINT sos_alerts_status_check CHECK (((alert_status)::text = ANY ((ARRAY['Pending'::character varying, 'Acknowledged'::character varying, 'Closed'::character varying])::text[])))
);

ALTER TABLE public.sos_alerts OWNER TO postgres;

ALTER TABLE public.sos_alerts ALTER COLUMN alert_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.sos_alerts_alert_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE ONLY public.sos_alerts
    ADD CONSTRAINT sos_alerts_pkey PRIMARY KEY (alert_id);

ALTER TABLE ONLY public.sos_alerts
    ADD CONSTRAINT sos_alerts_request_id_key UNIQUE (request_id);

ALTER TABLE ONLY public.sos_alerts
    ADD CONSTRAINT sos_alerts_reference_number_key UNIQUE (reference_number);

ALTER TABLE ONLY public.sos_alerts
    ADD CONSTRAINT sos_alerts_resident_id_fkey FOREIGN KEY (resident_id) REFERENCES public.users(user_id);

ALTER TABLE ONLY public.sos_alerts
    ADD CONSTRAINT sos_alerts_acknowledged_by_fkey FOREIGN KEY (acknowledged_by) REFERENCES public.users(user_id);

CREATE INDEX idx_sos_alerts_status_created ON public.sos_alerts USING btree (alert_status, created_at DESC);
CREATE INDEX idx_sos_alerts_resident_created ON public.sos_alerts USING btree (resident_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE public.sos_alerts TO emrs_app;
GRANT SELECT, USAGE ON SEQUENCE public.sos_alerts_alert_id_seq TO emrs_app;

\unrestrict GA1H1dmchRaxieyndXCYgBmgex0cLUdiVXAkB4YCBlgeCulM6QPhM7oIIa14p6M

